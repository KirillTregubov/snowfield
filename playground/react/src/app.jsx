import { useEffect, useState } from "react";
import { Snow } from "snowfield/react";
import { onCreate, options as initial } from "./options.js";

const style = { position: "relative", width: 200, height: 100, background: "#000" };

export function App() {
  const [options, setOptions] = useState(initial);
  const [density, setDensity] = useState(4000);
  const [size, setSize] = useState([0.5, 1]);
  useEffect(() => {
    // The tests change the component from outside.
    window.setOptions = setOptions;
    window.setDensity = setDensity;
    window.setLargest = (next) => setSize(([smallest]) => [smallest, next]);
  }, []);
  return (
    <div id="snow" style={style}>
      {options && (
        <Snow
          size={size}
          {...options}
          density={() => density}
          className="flakes"
          onCreate={onCreate}
        />
      )}
    </div>
  );
}
