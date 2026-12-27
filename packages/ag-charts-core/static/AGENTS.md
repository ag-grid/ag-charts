# ag-charts-core: a guide for coding agents

**Do not import from this package.** It is the internal runtime shared by `ag-charts-community` and
`ag-charts-enterprise`; its exports are not a public API and change without notice. `ModuleRegistry` is
re-exported by both: import it from the package your app uses.

Start with `node_modules/ag-charts-community/AGENTS.md`, or `node_modules/ag-charts-enterprise/AGENTS.md`
if the app uses Enterprise features. Option types are read in `node_modules/ag-charts-types/dist/types/src/`.
