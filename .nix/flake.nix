{
  description = "neko.js devshell";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = inputs:
    inputs.flake-utils.lib.eachDefaultSystem (system:
      let
        pkgs = inputs.nixpkgs.legacyPackages.${system};
      in
      {
        devShells.default = pkgs.mkShell {
          packages = [
            # CI formats with Ubuntu 24.04's clang-format; newer releases disagree.
            pkgs.llvmPackages_18.clang-tools
            pkgs.cmake
            pkgs.git
            pkgs.gnumake
            pkgs.jq
            pkgs.nixpkgs-fmt
            pkgs.nodejs_24
            pkgs.pnpm_11
          ];

          buildInputs = [ pkgs.libffi ];

          # The cc wrapper injects _FORTIFY_SOURCE, which warns at -O0 and so
          # breaks `make debug` under -Werror.
          hardeningDisable = [ "fortify" ];
        };
      });
}
