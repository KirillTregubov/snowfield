"use client";

import { useEffect, useRef } from "react";
import { createSnow } from "snowfield";

export function Snow() {
  const ref = useRef(null);
  useEffect(() => {
    const host = ref.current;
    const params = new URLSearchParams(location.search);
    const snow = createSnow(host, {
      density: 4000,
      speed: 10,
      ...JSON.parse(params.get("settings") ?? "{}"),
      worker: params.get("worker") !== "false",
      workerUrl: params.get("workerUrl") ?? undefined,
    });
    window.snow = snow;
    if (params.has("stop")) snow.destroy();
    let current = true;
    snow.ready.then((mode) => current && (host.dataset.mode = mode));
    return () => {
      current = false;
      snow.destroy();
    };
  }, []);
  const style = { position: "relative", width: 200, height: 100, background: "#000" };
  return <div id="snow" ref={ref} style={style} />;
}
