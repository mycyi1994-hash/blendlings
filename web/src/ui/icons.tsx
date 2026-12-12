// One small icon set for the whole UI (stroke icons on a 24 px grid, drawn in currentColor).
const P: Record<string, string> = {
  brush: "M14.5 4.5l5 5L10 19c-1.5 1.5-4.5 1.5-6 0 1.2-1 1-2.6 2.2-3.8z M12.5 6.5l5 5",
  bucket: "M10.5 3.5l8 8-6.2 6.2a2 2 0 0 1-2.8 0L4.3 12.5a2 2 0 0 1 0-2.8z M4 11.5h14.3 M20.5 15.5s1.5 2 1.5 3.2a1.5 1.5 0 0 1-3 0c0-1.2 1.5-3.2 1.5-3.2z M8 6l2.5-2.5",
  spray: "M8 10h7a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z M9.5 10V7h4v3 M17 5h.01 M20 3.5h.01 M20 6.5h.01 M17.5 8h.01 M4 6.5h5.5",
  line: "M5 19L19 5 M4 20h.01 M20 4h.01",
  eraser: "M15 4.5l5 5a1.5 1.5 0 0 1 0 2.1L12.6 19H8l-3.5-3.5a1.5 1.5 0 0 1 0-2.1l8.4-8.9a1.5 1.5 0 0 1 2.1 0z M9.5 9.5l6 6 M8 19h12",
  target: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z M12 11.2a.8.8 0 1 0 0 1.6.8.8 0 0 0 0-1.6z",
  seed: "M12 3c4 4 6 7 6 10a6 6 0 0 1-12 0c0-3 2-6 6-10z M9.5 14a2.5 2.5 0 0 0 2.5 2.5",
  exit: "M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4 M10 16l4-4-4-4 M14 12H4",
  soundOn: "M4 9.5h3.5L12 5.5v13l-4.5-4H4z M15.5 9a4 4 0 0 1 0 6 M18 6.5a7.5 7.5 0 0 1 0 11",
  soundOff: "M4 9.5h3.5L12 5.5v13l-4.5-4H4z M16 9.5l5 5 M21 9.5l-5 5",
  help: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7 M12 16.8v.2",
  close: "M6 6l12 12 M18 6L6 18",
  eye: "M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  camera: "M4 7h11a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z M16 10.5l5-3v9l-5-3",
  radar: "M12 3a9 9 0 1 0 9 9 M12 7.5a4.5 4.5 0 1 0 4.5 4.5 M12 12l6.5-6.5",
  ball: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M8.5 9a3 3 0 0 1 3-2.5",
  wallet: "M4 7a2 2 0 0 1 2-2h11v4 M4 7v10a2 2 0 0 0 2 2h13V9H6a2 2 0 0 1-2-2z M16 14h.5",
  down: "M12 4v14 M6 12l6 6 6-6",
  lock: "M6.5 11h11v9h-11z M8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  users: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20c.5-3.5 3.2-5.5 6.5-5.5s6 2 6.5 5.5 M16 4.5a3.5 3.5 0 0 1 0 6.5 M18.5 14.8c1.8.9 2.8 2.6 3 5.2",
  check: "M5 12.5l4.5 4.5L19 7.5",
  map: "M3 6l6-2.5 6 2.5 6-2.5v14.5L15 20.5l-6-2.5-6 2.5z M9 3.5v14.5 M15 6v14.5",
  fire: "M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1.2-3.6 2.4-4.6.3 1.6 1.1 2.6 2.1 3.1-.5-3 .3-5.7.5-8.5z",
  all: "M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z",
  dropper: "M2 22l1-1h3l9-9 M3 21v-3l9-9 M15 6l3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4z",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7.5V12l3 2",
  arrow: "M5 12h14 M13 6l6 6-6 6",
  chevron: "M6 15l6-6 6 6",
  up: "M12 19V5 M5.5 11.5L12 5l6.5 6.5",
  undo: "M9 14L4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
  drag: "M5 9l-3 3 3 3 M9 5l3-3 3 3 M15 19l-3 3-3-3 M19 9l3 3-3 3 M2 12h20 M12 2v20",
  share: "M4 13v6a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-6 M12 3v12 M7.5 7.5L12 3l4.5 4.5",
  replay: "M4 12a8 8 0 1 0 2.3-5.6 M4 4v4.5h4.5",
  dice: "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M8.5 8.5h.01 M15.5 8.5h.01 M12 12h.01 M8.5 15.5h.01 M15.5 15.5h.01",
  chain: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 20, stroke = 2 }: { name: IconName; size?: number; stroke?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name].split(" M").map((d, i) => (
        <path key={i} d={i ? "M" + d : d} />
      ))}
    </svg>
  );
}
