# neko for every platform we release, cross-compiled on one machine with zig.
{ lib
, stdenvNoCC
, runCommand
, writeShellScript
, cmake
, file
, gitMinimal
, libffi
, llvm
, ninja
, zig_0_17
, util-linux
, source
, simde
, version
}:

let
  zig = zig_0_17;

  linux = arch: {
    triple = "${arch}-linux-musl";
    cmakeFlags = [ (lib.cmakeFeature "CMAKE_SYSTEM_NAME" "Linux") ];
    # A static executable runs on every distribution but cannot dlopen(), so
    # neko:ffi would have nothing to load.
    ffiHost = null;
    format = "ELF 64-bit LSB executable, .*, statically linked, stripped";
  };

  # For those who need dlopen(). The version is the oldest glibc it runs on;
  # Node.js draws the line there too.
  linuxGnu = arch: linux arch // {
    triple = "${arch}-linux-gnu.2.28";
    ffiHost = "${arch}-linux-gnu";
    format = "ELF 64-bit LSB (pie )?executable, .*, dynamically linked, .*, stripped";
  };

  macos = arch: {
    # zig's own default is the newest macOS it knows.
    triple = "${arch}-macos.13.0";
    cmakeFlags = [
      (lib.cmakeFeature "CMAKE_SYSTEM_NAME" "Darwin")
      # CMake insists on one, but only uses it to install shared libraries.
      (lib.cmakeFeature "CMAKE_INSTALL_NAME_TOOL" "install_name_tool")
      (lib.cmakeFeature "LWS_SYSCONFIG_FW" "${./macos/frameworks}/SystemConfiguration.framework")
      (lib.cmakeFeature "LWS_COREFOUNDATION_FW" "${./macos/frameworks}/CoreFoundation.framework")
      (lib.cmakeFeature "TJS_SECURITY_FW" "${./macos/frameworks}/Security.framework")
      (lib.cmakeFeature "TJS_COREFOUNDATION_FW" "${./macos/frameworks}/CoreFoundation.framework")
    ];
    # Without the error, a function newer than the version above is a null
    # pointer on that version, and configure checks report it as available.
    cflags = "-isystem ${./macos/include} -Werror=unguarded-availability-new"
      # Otherwise most functions cannot be described in Apple's compact unwind format, and get a
      # second description in __eh_frame.
      + lib.optionalString (arch == "aarch64") " -fno-asynchronous-unwind-tables -fno-omit-frame-pointer";
    # zig's -s leaves the symbol table in Mach-O files. llvm-strip also renews the ad-hoc signature.
    strip = true;
    sharedLibrary = "dylib";
    ffiHost = "${arch}-apple-darwin";
    format = "Mach-O 64-bit (arm64|x86_64) executable";
  };

  windows = arch: {
    triple = "${arch}-windows-gnu";
    exe = ".exe";
    sharedLibrary = "dll";
    cmakeFlags = [
      (lib.cmakeFeature "CMAKE_SYSTEM_NAME" "Windows")
      # Empty rather than unset: lws would find MinGW's pthread.h, and the code
      # that enables does not compile.
      (lib.cmakeFeature "LWS_HAVE_PTHREAD_H" "")
    ];
    cflags = "-isystem ${./windows/include}";
    # zig's MinGW has no pathcch library; this one also provides PathCchCombine.
    linkerFlags = "-lapi-ms-win-core-path-l1-1-0";
    # - Outside MSVC, __declspec(thread) is ignored with a warning, and Workers
    #   then share what should be per thread.
    # - clang takes a comment that ends in a backslash and a space for one that
    #   continues on the next line.
    # - COFF has no .type directive.
    # - WAMR passes arguments by the x86_64 convention on any Windows, but arm64
    #   has the same one everywhere.
    postPatch = ''
      substituteInPlace deps/wamr/core/shared/platform/windows/platform_internal.h \
        --replace-fail '__declspec(thread)' __thread
      sed -i 's/\\ $/\\./' deps/wamr/core/shared/platform/windows/win_file.c
      sed -i '/^ *\.type /d' deps/wamr/core/iwasm/common/arch/invokeNative_aarch64_simd.s
      substituteInPlace deps/wamr/core/iwasm/common/wasm_runtime_common.c \
        --replace-fail $'#if defined(_WIN32) || defined(_WIN32_)\n#define MAX_REG_FLOATS' \
                       $'#if defined(_WIN32) && !defined(BUILD_TARGET_AARCH64)\n#define MAX_REG_FLOATS' \
        --replace-fail '#if defined(_WIN32) || defined(_WIN32_) || defined(BUILD_TARGET_RISCV64_LP64)' \
                       '#if (defined(_WIN32) && !defined(BUILD_TARGET_AARCH64)) || defined(BUILD_TARGET_RISCV64_LP64)'
    '';
    ffiHost = "${arch}-w64-mingw32";
    format = "PE32\\+ executable .*\\(console\\)";
  };

  # .github/workflows/release.yml lists these again, with a machine to test each on.
  targets = {
    linux-arm64 = linux "aarch64";
    linux-arm64-gnu = linuxGnu "aarch64";
    linux-x86_64 = linux "x86_64";
    linux-x86_64-gnu = linuxGnu "x86_64";
    macos-arm64 = macos "aarch64";
    macos-x86_64 = macos "x86_64";
    windows-arm64 = windows "aarch64";
    windows-x86_64 = windows "x86_64";
  };

  # `baseline` so that the build machine's CPU does not influence the output.
  # -O3 and -s are here because zig compiles its own libraries once per
  # combination of such flags; see mkZigLibs.
  # libuv links `synchronization`, which zig's MinGW has under another name.
  compiler = tool: triple: writeShellScript "zig-${tool}-${triple}" ''
    for arg; do
      shift
      [ "$arg" != -lsynchronization ] || arg=-lapi-ms-win-core-synch-l1-2-0
      set -- "$@" "$arg"
    done
    exec ${lib.getExe zig} ${tool} -target ${triple} -mcpu=baseline -O3 -s "$@"
  '';
  zigTool = tool: writeShellScript "zig-${tool}" ''exec ${lib.getExe zig} ${tool} "$@"'';

  zigEnv = triple: {
    CC = compiler "cc" triple;
    CXX = compiler "c++" triple;
    AR = zigTool "ar";
    RANLIB = zigTool "ranlib";
  };

  # A zig cache that holds the target's libc and libc++. zig compiles them on
  # first use, which takes longer than all of neko.
  mkZigLibs = name: { triple, ... }: runCommand "zig-libs-${name}"
    {
      env = zigEnv triple;
      nativeBuildInputs = lib.optional stdenvNoCC.hostPlatform.isLinux util-linux;
    }
    (lib.optionalString stdenvNoCC.hostPlatform.isLinux ''
      # zig starts one compiler per CPU it may run on, whatever --cores says.
      taskset -cp "$(shuf -i 0-$(($(nproc --all) - 1)) -n "$NIX_BUILD_CORES" | paste -sd,)" $$
    '' + ''
      export ZIG_GLOBAL_CACHE_DIR=$out ZIG_LOCAL_CACHE_DIR=$out
      echo 'int main(void) { return 0; }' | tee main.c > main.cpp
      $CC main.c -o main-c
      $CXX main.cpp -o main-cpp
    '');

  useZigLibs = zigLibs: ''
    cp -r --no-preserve=mode ${zigLibs} $TMPDIR/zig-cache
    export ZIG_GLOBAL_CACHE_DIR=$TMPDIR/zig-cache ZIG_LOCAL_CACHE_DIR=$TMPDIR/zig-cache
  '';

  mkLibffi = name: { triple, ffiHost, ... }@target: stdenvNoCC.mkDerivation {
    pname = "libffi-${name}";
    inherit (libffi) version src;
    env = zigEnv triple // {
      CXX = "no";
      CFLAGS = "";
      LD = zigTool "ld.lld";
    };
    # zig's compiler_rt has no __clear_cache for Windows.
    postPatch = ''
      substituteInPlace src/aarch64/ffi.c \
        --replace-fail '#elif defined (__GNUC__)' '#elif defined (__GNUC__) && !defined (_WIN32)'
    '';
    preConfigure = useZigLibs (mkZigLibs name target);
    configureFlags = [
      "--host=${ffiHost}"
      "--disable-shared"
      "--disable-docs"
      "--disable-multi-os-directory"
    ];
    enableParallelBuilding = true;
    dontFixup = true;
  };

  mkNeko = name: { triple, cmakeFlags, ffiHost, format, exe ? "", sharedLibrary ? "so", strip ? false, cflags ? "", linkerFlags ? "", postPatch ? "" }@target:
    let
      ffi = mkLibffi name target;
      runsHere = triple == "${stdenvNoCC.hostPlatform.parsed.cpu.name}-linux-musl" && stdenvNoCC.hostPlatform.isLinux;
    in
    stdenvNoCC.mkDerivation {
      pname = "nekojs-${name}";
      inherit version postPatch;
      # `testlibs` is what `neko test tests/` needs in build/ besides neko.
      outputs = [ "out" "testlibs" ];
      inherit (source) src postUnpack;
      # Some of the flags contain spaces.
      __structuredAttrs = true;

      # CMake applies patches/ to deps/ with `git apply` at configure time.
      nativeBuildInputs = [ cmake gitMinimal ninja ];
      env = zigEnv triple;

      # The prefix map keeps the build directory out of __FILE__.
      preConfigure = useZigLibs (mkZigLibs name target) + ''
        flags="-Wno-date-time -ffile-prefix-map=$PWD=neko.js ${cflags}"
        cmakeFlagsArray+=("-DCMAKE_C_FLAGS=$flags" "-DCMAKE_CXX_FLAGS=$flags")
      '';
      cmakeFlags = cmakeFlags ++ [
        (lib.cmakeFeature "CMAKE_SYSTEM_PROCESSOR" (lib.head (lib.splitString "-" triple)))
        # Without a root, CMake finds libraries of the build machine.
        (lib.cmakeFeature "CMAKE_FIND_ROOT_PATH" "/var/empty")
        (lib.cmakeFeature "CMAKE_FIND_ROOT_PATH_MODE_LIBRARY" "ONLY")
        (lib.cmakeFeature "CMAKE_FIND_ROOT_PATH_MODE_INCLUDE" "ONLY")
        (lib.cmakeFeature "CMAKE_EXE_LINKER_FLAGS" linkerFlags)
        (lib.cmakeBool "BUILD_WITH_GC_SECTIONS" true)
        (lib.cmakeBool "BUILD_WITH_SMALL_COLD_CODE" true)
        (lib.cmakeBool "BUILD_WITH_FFI" (ffiHost != null))
        # mimalloc would otherwise require ARMv8.1.
        (lib.cmakeBool "MI_NO_OPT_ARCH" true)
        (lib.cmakeFeature "FETCHCONTENT_SOURCE_DIR_SIMDE" "${simde}")
      ] ++ lib.optionals strip [
        (lib.cmakeBool "BUILD_WITH_STRIP" true)
        (lib.cmakeFeature "CMAKE_STRIP" "${llvm}/bin/llvm-strip")
      ] ++ lib.optionals (ffiHost != null) [
        (lib.cmakeFeature "FFI_LIB" "${ffi}/lib/libffi.a")
        (lib.cmakeFeature "FFI_INCLUDE_DIR" "${ffi}/include")
      ];

      ninjaFlags = [ "tjs-cli" "ffi-test" "sqlite-test" ];

      installPhase = ''
        runHook preInstall
        cmake --install .
        install -Dm755 lib{ffi,sqlite}-test.${sharedLibrary} -t $testlibs
        runHook postInstall
      '';

      # strip and patchelf only know the build machine's formats.
      dontFixup = true;
      passthru = { libffi = ffi; zigLibs = mkZigLibs name target; };
      # Neither a store path nor the build directory means anything elsewhere.
      allowedReferences = [ ];

      doInstallCheck = true;
      nativeInstallCheckInputs = [ file ];
      installCheckPhase = ''
        runHook preInstallCheck
        file -b $out/bin/neko${exe} | tee /dev/stderr | grep -qE '^${format}'
        if grep -a -o "$NIX_BUILD_TOP/$sourceRoot.\{0,80\}" $out/bin/neko${exe}; then
          echo "neko${exe} contains paths of the build directory" >&2
          exit 1
        fi
      '' + lib.optionalString strip ''
        if ${llvm}/bin/llvm-nm $out/bin/neko${exe} | grep ' _JS_NewContext$'; then
          echo "neko${exe} is not stripped" >&2
          exit 1
        fi
      '' + lib.optionalString runsHere ''
        test "$($out/bin/neko --version)" = v${version}
      '' + ''
        runHook postInstallCheck
      '';

      meta = {
        description = "neko.js for ${name}, cross-compiled";
        license = lib.licenses.mit;
        mainProgram = "neko${exe}";
      };
    };

  packages = lib.mapAttrs mkNeko targets;
in
lib.mapAttrs' (name: lib.nameValuePair "nekojs-${name}") packages // {
  nekojs-cross = runCommand "nekojs-cross-${version}" { } (lib.concatStrings (lib.mapAttrsToList
    (name: package:
      let exe = targets.${name}.exe or ""; in ''
        install -Dm755 ${package}/bin/neko${exe} $out/neko-${name}${exe}
      '')
    packages));
}
