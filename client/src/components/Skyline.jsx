import React from "react";
// Decorative skyline. Window placement stays stable through React rerenders.
const range = (n) => Array.from({ length: n }, (_, i) => i);
const noise = (i) => Math.abs(Math.sin(i * 143.21) * 931) % 1;
function Tower({ x, width: w, h, i }) {
  const y = 322 - h,
    face = w * 0.66;
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d={`M0 0 L${face} -7 L${w} 0 V${h} H0Z`} fill="url(#tower)" />
      <path d={`M${face} -7 L${w} 0 V${h} H${face}Z`} fill="#0b2049" />
      <path
        d={`M0 ${h} V0 L${face} -7 L${w} 0`}
        stroke="#80ecff"
        opacity=".65"
        fill="none"
      />
      <rect
        y="2"
        width={w}
        height={h - 2}
        fill={i % 2 ? "url(#windows)" : "url(#bands)"}
        opacity={i % 3 === 0 ? 0.4 : 0.72}
      />
      {h > 125 && (
        <>
          <path
            d={`M${face} ${h} V-7 M${face - 5} -5 V${h}`}
            stroke="#80ebff"
            opacity=".56"
          />
          <path d={`M${w / 2} -4 v-23`} stroke="#91dffa" />
          <circle cx={w / 2} cy="-27" r="2" fill="#ffc4a1" className="blink" />
        </>
      )}
    </g>
  );
}
export default React.memo(function Skyline() {
  return (
    <svg className="sky" viewBox="0 0 800 430" aria-hidden="true">
      <defs>
        {Object.entries({
          sky: ["#0c2453", "#235da0", "#83c9e8", "#f8afab"],
          tower: ["#254f8b", "#112b60", "#071735"],
          water: ["#174477", "#081934", "#071429"],
          moon: ["#fffad6", "#ffbda4", "#fc94a9"],
        }).map(([id, colors]) => (
          <linearGradient id={id} key={id} x2="0" y2="1">
            {colors.map((color, i) => (
              <stop
                key={i}
                offset={i / (colors.length - 1)}
                stopColor={color}
              />
            ))}
          </linearGradient>
        ))}
        <radialGradient id="halo">
          <stop stopColor="#ffb9ae" stopOpacity=".8" />
          <stop offset="1" stopColor="#ffb9ae" stopOpacity="0" />
        </radialGradient>
        <pattern
          id="windows"
          width="28"
          height="36"
          patternUnits="userSpaceOnUse"
        >
          {range(20).map((i) => (
            <rect
              key={i}
              x={(i % 4) * 7}
              y={Math.floor(i / 4) * 7}
              width="3"
              height="3"
              fill={i % 3 ? "#a4eaff" : "#ffc398"}
              opacity={noise(i)}
            />
          ))}
        </pattern>
        <pattern
          id="bands"
          width="20"
          height="19"
          patternUnits="userSpaceOnUse"
        >
          <path d="M0 3H20M0 8H20M0 13H20" stroke="#84cdfa" opacity=".6" />
          <path d="M0 0V19M9 0V19" stroke="#0a254c" />
        </pattern>
      </defs>
      <rect width="800" height="325" fill="url(#sky)" />
      {range(75).map((i) => (
        <circle
          key={i}
          cx={800 * noise(i)}
          cy={160 * noise(i + 201)}
          r={noise(i + 62) + 0.22}
          fill="white"
          opacity={noise(i + 8)}
        />
      ))}
      <circle cx="531" cy="176" r="210" fill="url(#halo)" />
      <circle cx="531" cy="176" r="89" fill="url(#moon)" />
      {[116, 151, 190].map((r) => (
        <circle
          key={r}
          cx="531"
          cy="176"
          r={r}
          stroke="white"
          opacity=".17"
          fill="none"
        />
      ))}
      <g className="cloud" fill="#ffe0dd" opacity=".42">
        <path d="M242 144l126-9 39 5 88 4zM529 182l95-7 24 4 134 3zM635 89l71-6 30 4 55 2z" />
      </g>
      <path
        fill="#5277ae"
        d="M0 237l140-32 80 13 94-36 126 56 118-29 58 12 110-57 74 15v150H0Z"
      />
      {range(56).map((i) => (
        <rect
          key={i}
          x={i * 15}
          y={210 + noise(i) * 82}
          width={14 + noise(i + 5) * 16}
          height="130"
          fill="#284c88"
          opacity=".62"
        />
      ))}
      <g id="blocks">
        {[
          [56, 65, 103],
          [113, 42, 66],
          [146, 58, 130],
          [213, 46, 81],
          [268, 53, 145],
          [329, 42, 110],
          [369, 32, 178],
          [390, 52, 219],
          [441, 36, 167],
          [470, 53, 94],
          [535, 34, 125],
          [566, 54, 82],
          [610, 53, 158],
          [660, 38, 205],
          [696, 60, 134],
          [765, 42, 173],
        ].map(([x, w, h], i) => (
          <Tower key={i} x={x} width={w} h={h} i={i} />
        ))}
      </g>
      <rect y="322" width="800" height="108" fill="url(#water)" />
      <use
        href="#blocks"
        transform="translate(0 478) scale(1 -.48)"
        opacity=".37"
      />
      {range(182).map((i) => (
        <path
          key={i}
          d={`M${noise(i) * 800} ${325 + noise(i + 27) * 100}h${4 + noise(i + 14) * 33}`}
          stroke={i % 4 ? "#7bcfff" : "#ffd1a3"}
          opacity={0.1 + noise(i) * 0.5}
        />
      ))}
      <g stroke="#071a3a" strokeWidth="9">
        <path d="M136 311H800M283 308V184M595 308V184M282 307v32M595 307v32" />
      </g>
      <g fill="none" stroke="#b9efff">
        <path
          d="M130 306Q247 282 283 184Q435 391 595 184Q664 287 822 306"
          strokeWidth="2"
        />
        {range(25).map((i) => {
          const p = i / 24;
          return (
            <path
              key={i}
              opacity=".8"
              d={`M${283 + 312 * p} 305V${184 + 414 * p * (1 - p)}`}
            />
          );
        })}
        <path d="M120 306H800" stroke="#ffc797" strokeWidth="2" />
        <path
          className="traffic"
          strokeDasharray="9 65"
          strokeWidth="3"
          d="M125 305H810"
        />
      </g>
    </svg>
  );
});
