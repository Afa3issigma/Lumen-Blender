# Lumen source
The original modeler modules and styles are unchanged. A small React/Vite entry point replaces the hosting-specific wrapper.

Use a current Node.js release compatible with the pinned Vite version. Run `npm install`, then `npm run dev`. For static deployment, run `npm run build`; host the generated `dist` directory. Package versions are copied from the original lock file. This source build requires access to those packages.

The separate Lumen-web.zip contains a ready-to-host build recovered from the compiled application and needs no package installation. Projects are stored in browser storage; export existing Lumen JSON projects before changing origins.
