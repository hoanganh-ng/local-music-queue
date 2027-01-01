// What Vite gives for an import with `?raw`: the file's text.
declare module "*?raw" {
  const text: string;
  // biome-ignore lint/style/noDefaultExport: this describes Vite's import, which is a default one.
  export default text;
}

// And for many files at once. Only the one form the tests use.
interface ImportMeta {
  glob(
    pattern: string,
    options: { query: "?raw"; import: "default"; eager: true },
  ): Record<string, string>;
}
