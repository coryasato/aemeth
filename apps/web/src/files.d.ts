// `@aemeth/web/files`: every file of the UI's build, as `vite.config.ts` writes it. The engine's
// Worker bundle gets the build (the `workerd` condition); anything else, a test or the stack
// being planned, gets `files.stub.json`, which has none. Read it with a Schema: it is data.
declare const files: unknown;
export default files;
