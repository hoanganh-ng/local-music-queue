import { scenes } from "./scenes.ts";

/** Changes the address and reloads, so that every scene starts clean. */
export function Switches({ scene, mode }: { scene: string; mode: string }) {
  const go = (name: string, value: string) => {
    const address = new URL(window.location.href);
    address.pathname = "/";
    address.searchParams.set(name, value);
    window.location.assign(address);
  };
  return (
    <div class="switches">
      <select aria-label="Scene" value={scene} onChange={(e) => go("scene", e.currentTarget.value)}>
        {scenes.map((each) => (
          <option key={each.id} value={each.id}>
            {each.name}
          </option>
        ))}
      </select>
      <select aria-label="Colours" value={mode} onChange={(e) => go("mode", e.currentTarget.value)}>
        <option value="device">As the device</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </div>
  );
}
