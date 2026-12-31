// What Vite gives for an import with `?raw`: the file's text.
declare module "*?raw" {
  const text: string;
  // biome-ignore lint/style/noDefaultExport: this describes Vite's import, which is a default one.
  export default text;
}
