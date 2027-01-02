{
  description = "neko.js, a nimble JavaScript runtime";

  inputs = {
    # Deliberately not shared with .nix/, which has its own lock: the devshell
    # and the package are updated independently.
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";

    # The deps/ submodules. `self.submodules` would also fetch quickjs's
    # test262, which git skips (`update = none`), and fails on a normal clone.
    # scripts/sync-nix-deps.sh copies the revisions from git.
    libuv = { url = "github:libuv/libuv/dd9f081cc55a4d83e2a976848d074f28ee5f34eb"; flake = false; };
    libwebsockets = { url = "github:orz-forks/libwebsockets/cb268f3dad18ac4335137721d5cf7fbebe3b5af7"; flake = false; };
    mbedtls = { url = "github:Mbed-TLS/mbedtls/068ff080b369adfac81509f9b57b2afabaf82dc5"; flake = false; };
    mbedtls-framework = { url = "github:Mbed-TLS/mbedtls-framework/dde0c4a0e448a0552f18817dcea633bb851fd288"; flake = false; };
    mimalloc = { url = "github:microsoft/mimalloc/a5969c54000f44cd45968e830f6482592373cb0e"; flake = false; };
    quickjs = { url = "github:quickjs-ng/quickjs/7b5f588e0f9b643e2996f291bfc861abeaceddc2"; flake = false; };
    wamr = { url = "github:bytecodealliance/wasm-micro-runtime/8c18e3f68b16c4bcaf05996b2636f6ed2b4cf629"; flake = false; };
    # Not a submodule: WAMR's CMake downloads it, which the sandbox forbids.
    simde = { url = "github:simd-everywhere/simde/v0.8.2"; flake = false; };
  };

  outputs = { nixpkgs, ... }@inputs:
    let
      inherit (nixpkgs) lib;
      systems = [ "x86_64-linux" "aarch64-linux" "aarch64-darwin" ];

      cmakeLists = lib.readFile ./CMakeLists.txt;
      versionPart = part:
        lib.head (builtins.match ".*set\\(TJS__VERSION_${part} \"?([^\")]*)\"?\\).*" cmakeLists);
      version = lib.concatMapStringsSep "." versionPart [ "MAJOR" "MINOR" "PATCH" ]
        + versionPart "SUFFIX";

      submodules = {
        "deps/libuv" = inputs.libuv;
        "deps/libwebsockets" = inputs.libwebsockets;
        "deps/mbedtls" = inputs.mbedtls;
        "deps/mbedtls/framework" = inputs.mbedtls-framework;
        "deps/mimalloc" = inputs.mimalloc;
        "deps/quickjs" = inputs.quickjs;
        "deps/wamr" = inputs.wamr;
      };

      source = {
        src = lib.fileset.toSource {
          root = ./.;
          fileset = lib.fileset.unions [
            ./CMakeLists.txt
            ./deps/ada
            ./deps/miniz
            ./deps/sqlite3
            ./deps/tweetnacl
            ./patches
            # src/bundles/c is committed and CI keeps it in sync with src/js,
            # so the build needs neither node nor pnpm.
            (lib.fileset.difference ./src ./src/js)
            ./tests/fixtures/clock-test-lib.c
            ./tests/fixtures/ffi-test-lib.c
            ./tests/fixtures/sqlite-test-ext.c
          ];
        };

        # Attribute names sort parents before children, so mbedtls exists by the
        # time its framework is copied into it.
        # Timestamps are kept because nixpkgs takes SOURCE_DATE_EPOCH, and so
        # __DATE__, from the newest file. It skips files made during the build,
        # but without a sandbox not those made before another build started.
        postUnpack = lib.concatStrings (lib.mapAttrsToList
          (path: src: ''
            mkdir -p $sourceRoot/${path}
            cp -r --preserve=timestamps --no-preserve=mode ${src}/. $sourceRoot/${path}
          '')
          submodules);
      };

      nekojs' =
        { lib, stdenv, cmake, git, libffi, versionCheckHook }:
        stdenv.mkDerivation {
          pname = "nekojs";
          inherit version;
          inherit (source) src postUnpack;

          # CMake applies patches/ to deps/ with `git apply` at configure time.
          nativeBuildInputs = [ cmake git ];
          buildInputs = [ libffi ];
          cmakeFlags = [ (lib.cmakeFeature "FETCHCONTENT_SOURCE_DIR_SIMDE" "${inputs.simde}") ];

          buildFlags = [ "tjs-cli" ];

          # The default `make install` would build the test libraries first.
          installPhase = ''
            runHook preInstall
            cmake --install .
            runHook postInstall
          '';

          doInstallCheck = true;
          nativeInstallCheckInputs = [ versionCheckHook ];

          meta = {
            description = "Nimble JavaScript runtime built on QuickJS-ng and libuv";
            license = lib.licenses.mit;
            mainProgram = "neko";
            platforms = systems;
          };
        };
    in
    {
      packages = lib.genAttrs systems (system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          nekojs = pkgs.callPackage nekojs' { };
        in
        {
          inherit nekojs;
          default = nekojs;
        } // pkgs.callPackages ./cross {
          inherit source version;
          inherit (inputs) simde;
        });
    };
}
