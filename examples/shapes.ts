import { shapesToSvg, type Shape } from "excalictl";

const shapes = [
  {
    type: "group",
    id: "signal",
    children: [
      {
        type: "path",
        id: "pulse",
        d: "M 16 80 H 40 L 54 38 L 75 112 L 91 80 H 114 C 130 80 132 56 146 56 S 162 80 180 80",
        stroke: "#087f5b",
        strokeWidth: 4,
      },
      { type: "text", id: "name", x: 53, y: 138, text: "Input", fontSize: 18, fill: "#087f5b" },
    ],
  },
  {
    type: "diamond",
    id: "gate",
    x: 224,
    y: 28,
    width: 104,
    height: 104,
    stroke: "#364fc7",
    fill: "#edf2ff",
  },
  {
    type: "arrow",
    id: "gate->out",
    edge: ["gate", "out"],
    points: [
      [334, 80],
      [406, 80],
    ],
    stroke: "#343a40",
  },
  {
    type: "rectangle",
    id: "out",
    x: 412,
    y: 48,
    width: 144,
    height: 64,
    label: { text: "Output", fill: "#1864ab" },
    fill: "#e7f5ff",
    stroke: "#1864ab",
  },
  {
    type: "freedraw",
    id: "mark",
    points: [
      [428, 133],
      [463, 129],
      [494, 130],
      [522, 135],
      [537, 132],
    ],
    pressures: [0.2, 0.55, 0.7, 0.55, 0.2],
    stroke: "#e67700",
    strokeWidth: 3,
  },
] as const satisfies readonly Shape[];

console.log(shapesToSvg(shapes));
