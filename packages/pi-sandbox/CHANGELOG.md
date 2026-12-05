# @howaboua/pi-sandbox

## 0.1.10

- Call `sandbox({})` for action arguments, YAML configuration, and service and preview options. In Code and Notebook, use `tools.sandbox()`. These empty calls replace the explicit `help`, `help config` and `help services` inputs.

## 0.1.9

- Sandbox help now states that sandboxes continue after the session exits.

## 0.1.8

- Sandbox help shows default CPU and RAM, resource profiles and service preview options.
- Shortened error messages for uncertain starts, incomplete templates and services that have not become ready.

## 0.1.7

- Sandbox command waits use fewer guest processes to check whether a command has finished.
- Sandbox help clarifies command wait timeouts and warns against secrets in templates or setup commands.

## 0.1.6

- Fixed short sandbox commands occasionally reporting a startup failure.
- Sandbox creation dates now use minute precision.
- Removed the TypeBox installation requirement.

## 0.1.5

- Requires Pi 1.5 or newer.
  - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`.

  Sandbox list and inspect now show configured base-image asset paths for reuse in new environment YAML, including stopped instances and prepared templates.

## 0.1.4

- Fixed TypeScript calls rejecting action objects while equivalent JSON strings worked.
- Fixed concurrent first calls failing while the sandbox client was loading.

## 0.1.3

- - Accept action objects alongside JSON text in Code and Notebook.

## 0.1.2

- Made help discovery consistent in Code and Notebook.

## 0.1.1

- Added Pi Sandbox for persistent local Gondolin environments and app previews.
  - Named instances and reusable prepared templates retain guest files across disk checkpoints and reopen.
  - Managed services provide readiness checks, restart supervision and localhost HTTP and WebSocket previews.
  - Guest commands, file access and temporary SSH terminals work without forwarding host credentials.
