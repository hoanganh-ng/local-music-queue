export { RegistryObject } from "./registry-object.ts";
export { RoomObject } from "./room-object.ts";

// biome-ignore lint/style/noDefaultExport: Cloudflare calls the default export for HTTP.
export default {
  fetch(): Response {
    return new Response(null, { status: 404 });
  },
};
