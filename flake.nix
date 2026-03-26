{
  description = "OpenThread Visualizer";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-24.11";
  };

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};

      app = pkgs.buildNpmPackage {
        pname = "openthread-visualizer";
        version = "1.0.0";
        src = ./.;
        npmDepsHash = "sha256-qahmihjNFtkwQq6jddJ1vvO5zH4fyOXB/dktr86wYdw=";
        dontNpmBuild = true;

        installPhase = ''
          mkdir -p $out/lib/openthread-visualizer
          cp -r node_modules $out/lib/openthread-visualizer/
          cp -r src $out/lib/openthread-visualizer/
          cp package.json tsconfig.json $out/lib/openthread-visualizer/
          cp secrets.yaml $out/lib/openthread-visualizer/
        '';
      };

      entrypoint = pkgs.writeShellScriptBin "openthread-visualizer" ''
        export NODE_TLS_REJECT_UNAUTHORIZED=0
        cd ${app}/lib/openthread-visualizer
        exec ${pkgs.nodejs_20}/bin/node \
          --import ${app}/lib/openthread-visualizer/node_modules/tsx/dist/esm/index.mjs \
          ${app}/lib/openthread-visualizer/src/server.ts "$@"
      '';

      # Local wrapper that decrypts HA_TOKEN from sops before running
      localWrapper = pkgs.writeShellScriptBin "openthread-visualizer" ''
        SECRETS_FILE="''${OT_SECRETS_FILE:-${app}/lib/openthread-visualizer/secrets.yaml}"
        export HA_TOKEN="$(${pkgs.sops}/bin/sops -d --extract '["ha_token"]' "$SECRETS_FILE")"
        exec ${entrypoint}/bin/openthread-visualizer "$@"
      '';
    in
    {
      packages.${system} = {
        default = localWrapper;

        docker = pkgs.dockerTools.buildLayeredImage {
          name = "openthread-visualizer";
          tag = "latest";

          contents = pkgs.buildEnv {
            name = "image-root";
            paths = [
              entrypoint
              pkgs.busybox
              pkgs.dockerTools.fakeNss
            ];
            pathsToLink = [ "/bin" "/lib" "/etc" ];
          };

          config = {
            Cmd = [ "${entrypoint}/bin/openthread-visualizer" ];
            ExposedPorts = { "3000/tcp" = { }; };
            Env = [
              "NODE_TLS_REJECT_UNAUTHORIZED=0"
            ];
          };
        };
      };

      devShells.${system}.default = pkgs.mkShell {
        buildInputs = with pkgs; [
          nodejs_20
          nodePackages.typescript
          playwright-driver.browsers
          sops
          age
        ];

        shellHook = ''
          export NODE_TLS_REJECT_UNAUTHORIZED=0
          export PLAYWRIGHT_BROWSERS_PATH=${pkgs.playwright-driver.browsers}
          export PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true
          echo "OpenThread Visualizer dev shell"
        '';
      };
    };
}
