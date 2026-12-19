import { number, requireValue as check } from "./drawing.ts";
import type { Point } from "./types.ts";

export const hasCurve = (d: string) => /[QCSTA]/i.test(d);

// 回転と半径を取り除いた単位円で中心を求め、最大 11.25 度ずつ進む。
function arc(
  start: Point,
  end: Point,
  rx: number,
  ry: number,
  degrees: number,
  large: boolean,
  sweep: boolean,
): Point[] {
  const [a, b] = start,
    [u, v] = end;
  if (a === u && b === v) return [];
  if (!rx || !ry) return [end];
  const theta = (degrees * Math.PI) / 180,
    cos = Math.cos(theta),
    sin = Math.sin(theta);
  const dx = (a - u) / 2,
    dy = (b - v) / 2;
  let x = (cos * dx + sin * dy) / rx,
    y = (cos * dy - sin * dx) / ry;
  const distance = Math.hypot(x, y);
  check(Number.isFinite(distance) && distance > 0, "楕円弧の半径が範囲外です");
  if (distance > 1) {
    x /= distance;
    y /= distance;
    rx *= distance;
    ry *= distance;
  }
  const factor =
    ((large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 - distance * distance))) / distance;
  const cx = y * factor,
    cy = -x * factor;
  const from = Math.atan2(y - cy, x - cx);
  let span = Math.atan2(-y - cy, -x - cx) - from;
  if (sweep && span < 0) span += 2 * Math.PI;
  if (!sweep && span > 0) span -= 2 * Math.PI;
  const steps = Math.ceil((Math.abs(span) * 16) / Math.PI - 1e-12);
  const points: Point[] = [];
  for (let i = 1; i < steps; i++) {
    const t = from + (span * i) / steps;
    const px = (cx + Math.cos(t)) * rx,
      py = (cy + Math.sin(t)) * ry;
    points.push([(a + u) / 2 + cos * px - sin * py, (b + v) / 2 + sin * px + cos * py]);
  }
  points.push(end);
  return points;
}

function tokens(d: string, id: string) {
  check(typeof d === "string" && d.length <= 50000, id + ": d が不正です");
  const parts = d.match(/[MLHVQCTSAZ]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  check(
    parts.join("") === d.replace(/[\s,]/g, "") && /^[Mm]/.test(d) && !/[Mm]/.test(d.slice(1)),
    id + ": 単一の M L H V Q T C S A Z パスのみ",
  );
  return parts;
}

// 2 本目以降の m は直前の終点を基準にする。後続の暗黙の l は相対のまま残す。
export function subpaths(d: string, id: string) {
  check(typeof d === "string" && d.length <= 50000, id + ": d が不正です");
  const paths = d.split(/(?=[Mm])/);
  check(paths.length <= 500, id + ": パスの分割数が上限を超えます");
  let last: Point = [0, 0];
  let count = 0;
  return paths.map((part, i) => {
    let path = part.trim();
    if (i && path.startsWith("m")) {
      const args = tokens(path, id);
      const x = last[0] + number(args[1]),
        y = last[1] + number(args[2]);
      const next = args.slice(3);
      if (next.length && !/^[a-z]$/i.test(next[0])) next.unshift("l");
      path = ["M", x, y, ...next].join(" ");
    }
    const points = parsePath(path, id);
    count += points.length;
    check(count <= 5000, id + ": 頂点数の上限超過");
    last = points.at(-1)!;
    return { d: path, points };
  });
}

// SVG の読み込み時と保存した曲線の復元時に同じ規則で頂点を作る。
export function parsePath(d: string, id: string): Point[] {
  const parts = tokens(d, id);
  const pts: Point[] = [];
  let control: Point | undefined,
    previous = "";
  let i = 0,
    cmd = "";
  while (i < parts.length) {
    if (/^[a-z]$/i.test(parts[i])) cmd = parts[i++];
    const c = cmd.toUpperCase();
    const [a, b] = pts.at(-1) ?? [0, 0];
    const relative = c !== cmd;
    const read = () => number(parts[i++]);
    const point = (): Point => [read() + (relative ? a : 0), read() + (relative ? b : 0)];
    if (c === "Z") {
      check(i === parts.length, id + ": Z は末尾のみ");
      pts.push(pts[0]);
    } else if (c === "H") pts.push([read() + (relative ? a : 0), b]);
    else if (c === "V") pts.push([a, read() + (relative ? b : 0)]);
    else if (c === "A") {
      const rx = read(),
        ry = read(),
        degrees = read(),
        large = parts[i++],
        sweep = parts[i++];
      check(
        rx >= 0 && ry >= 0 && /^[01]$/.test(large) && /^[01]$/.test(sweep),
        id + ": 楕円弧の半径またはフラグが不正です",
      );
      pts.push(...arc([a, b], point(), rx, ry, degrees, large === "1", sweep === "1"));
    } else if (/[QTCS]/.test(c)) {
      const cubic = c === "C" || c === "S";
      const reflect = control && (cubic ? /[CS]/ : /[QT]/).test(previous);
      const first: Point =
        c === "C" || c === "Q"
          ? point()
          : reflect
            ? [2 * a - control![0], 2 * b - control![1]]
            : [a, b];
      control = cubic ? point() : first;
      const curve: Point[] = cubic ? [[a, b], first, control, point()] : [[a, b], first, point()];
      // ほぼ直線のときは終端の短い線分で矢尻が縮まないようにする。
      const [u, v] = curve.at(-1)!;
      const len = Math.hypot(u - a, v - b);
      const flat =
        len > 0 &&
        curve
          .slice(1, -1)
          .every(
            ([x, y]) =>
              Math.abs((x - a) * (v - b) - (y - b) * (u - a)) <= 2 * len &&
              Math.hypot(x - a, y - b) <= len &&
              Math.hypot(x - u, y - v) <= len,
          );
      const steps = flat ? 1 : 8;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        let p = curve;
        while (p.length > 1)
          p = p.slice(1).map(([u, v], j) => [p[j][0] * (1 - t) + u * t, p[j][1] * (1 - t) + v * t]);
        pts.push(p[0]);
      }
    } else pts.push(point());
    previous = c;
    check(pts.length <= 256, id + ": 頂点数の上限超過");
  }

  check(pts.length >= 2, id + ": 線の点が不足しています");
  check(
    pts.every(([x, y]) => Math.abs(x) <= 50000 && Math.abs(y) <= 50000),
    id + ": パスの座標が範囲外です",
  );
  return pts;
}
