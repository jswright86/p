import React, { useState, useRef, useEffect } from "react";

const SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const RX_UUID = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
const TX_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

const MAX_RPM = 6000;

const PITCHES = [
  { code: "FB", label: "Fastball", tag: "4-Seam", desc: "High velocity, slight backspin" },
  { code: "CH", label: "Changeup", tag: "Off-Speed", desc: "Lower RPM, timing disruptor" },
  { code: "CU", label: "Curveball", tag: "12-6 / Top", desc: "Topspin drop through the zone" },
  { code: "SL", label: "Slider", tag: "Glove Sweep", desc: "Sharp horizontal + downward break" },
  { code: "SC", label: "Screwball", tag: "Arm Run", desc: "Opposite horizontal break to slider" },
  { code: "KN", label: "Knuckleball", tag: "Flutter", desc: "Low spin for erratic wiffle break" },
];

function computePreviewRpms({ pitchType, handedness, distanceFt, intensity, customRpms }) {
  if (pitchType === "CUSTOM") {
    return {
      top: Math.min(MAX_RPM, Math.max(0, customRpms.top)),
      left: Math.min(MAX_RPM, Math.max(0, customRpms.left)),
      right: Math.min(MAX_RPM, Math.max(0, customRpms.right)),
    };
  }

  const distRatio = Math.min(1, Math.max(0.55, distanceFt / 40));
  const base = MAX_RPM * intensity * (0.7 + 0.3 * distRatio);

  let t = base;
  let l = base;
  let r = base;

  if (pitchType === "FB") {
    t = base * 0.96;
    l = base * 1.0;
    r = base * 1.0;
  } else if (pitchType === "CH") {
    t = base * 0.65;
    l = base * 0.68;
    r = base * 0.68;
  } else if (pitchType === "CU") {
    t = base * 0.55;
    l = base * 1.0;
    r = base * 1.0;
  } else if (pitchType === "SL") {
    t = base * 0.78;
    l = base * 0.6;
    r = base * 1.0;
  } else if (pitchType === "SC") {
    t = base * 0.78;
    l = base * 1.0;
    r = base * 0.6;
  } else if (pitchType === "KN") {
    const knBase = 1600 * (0.6 + 0.4 * distRatio);
    t = knBase;
    l = knBase * 1.02;
    r = knBase * 0.98;
  }

  if (handedness === "L") {
    const tmp = l;
    l = r;
    r = tmp;
  }

  return {
    top: Math.round(Math.min(MAX_RPM, Math.max(0, t))),
    left: Math.round(Math.min(MAX_RPM, Math.max(0, l))),
    right: Math.round(Math.min(MAX_RPM, Math.max(0, r))),
  };
}

function WheelMeter({ label, rpm, armed }) {
  const pct = Math.min(100, Math.max(0, (rpm / MAX_RPM) * 100));
  const active = armed && rpm > 0;

  return (
    <div
      style={{
        background: "#131924",
        border: `1px solid ${active ? "#38bdf8" : "#243044"}`,
        borderRadius: 12,
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "#94a3b8", textTransform: "uppercase" }}>
          {label}
        </span>
        <span
          style={{
            fontSize: 16,
            fontWeight: 700,
            fontVariantNumeric: "tabular-nums",
            color: active ? "#f8fafc" : "#64748b",
          }}
        >
          {Math.round(rpm)} <span style={{ fontSize: 11, fontWeight: 500, color: "#94a3b8" }}>RPM</span>
        </span>
      </div>
      <div
        style={{
          height: 8,
          borderRadius: 999,
          background: "#0b0f17",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: "100%",
            borderRadius: 999,
            background: active
              ? "linear-gradient(90deg, #0ea5e9 0%, #38bdf8 70%, #f97316 100%)"
              : "#334155",
            transition: "width 140ms ease-out",
          }}
        />
      </div>
    </div>
  );
}

export default function PitchingMachineGui() {
  const [connected, setConnected] = useState(false);
  const [armed, setArmed] = useState(false);
  const [pitch, setPitch] = useState("FB");
  const [handedness, setHandedness] = useState("R");
  const [distance, setDistance] = useState(40);
  const [intensity, setIntensity] = useState(0.85);
  const [customMode, setCustomMode] = useState(false);
  const [customRpms, setCustomRpms] = useState({ top: 4500, left: 4500, right: 4500 });
  const [telemetry, setTelemetry] = useState("Ready — Connect via BLE");
  const [espTargets, setEspTargets] = useState(null);

  const rxCharRef = useRef(null);
  const deviceRef = useRef(null);

  const previewRpms = computePreviewRpms({
    pitchType: customMode ? "CUSTOM" : pitch,
    handedness,
    distanceFt: distance,
    intensity,
    customRpms,
  });

  const displayedRpms = espTargets ?? previewRpms;

  useEffect(() => {
    return () => {
      if (deviceRef.current?.gatt?.connected) {
        deviceRef.current.gatt.disconnect();
      }
    };
  }, []);

  function parseTelemetry(msg) {
    setTelemetry(msg);
    if (!msg.startsWith("STATUS:")) return;
    const parts = msg.slice(7).split(",");
    const kv = {};
    for (const part of parts) {
      const [k, v] = part.split("=");
      if (k && v !== undefined) kv[k.trim()] = v.trim();
    }
    if (kv.ARM !== undefined) setArmed(kv.ARM === "1");
    if (kv.PITCH) {
      if (kv.PITCH === "CUSTOM") {
        setCustomMode(true);
      } else {
        setCustomMode(false);
        setPitch(kv.PITCH);
      }
    }
    if (kv.HAND === "R" || kv.HAND === "L") setHandedness(kv.HAND);
    if (kv.DIST && !Number.isNaN(Number(kv.DIST))) setDistance(Number(kv.DIST));
    if (kv.T !== undefined && kv.L !== undefined && kv.R !== undefined) {
      const t = Number(kv.T);
      const l = Number(kv.L);
      const r = Number(kv.R);
      if (![t, l, r].some(Number.isNaN)) {
        setEspTargets({ top: t, left: l, right: r });
        if (kv.PITCH === "CUSTOM") {
          setCustomRpms({ top: t, left: l, right: r });
        }
      }
    }
  }

  async function sendCmd(cmd) {
    if (!rxCharRef.current) return;
    try {
      const encoder = new TextEncoder();
      await rxCharRef.current.writeValue(encoder.encode(cmd + "\n"));
    } catch (err) {
      setTelemetry("Write error: " + err.message);
    }
  }

  async function connectBle() {
    if (!navigator.bluetooth) {
      setTelemetry("Web Bluetooth unavailable — use Chrome/Edge on Desktop or Android");
      return;
    }
    try {
      setTelemetry("Scanning for ESP32_Wiffle_Pitcher...");
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ name: "ESP32_Wiffle_Pitcher" }],
        optionalServices: [SERVICE_UUID],
      });

      device.addEventListener("gattserverdisconnected", () => {
        setConnected(false);
        setArmed(false);
        setEspTargets(null);
        rxCharRef.current = null;
        setTelemetry("Disconnected from ESP32");
      });

      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(SERVICE_UUID);
      const rxChar = await service.getCharacteristic(RX_UUID);
      const txChar = await service.getCharacteristic(TX_UUID);

      await txChar.startNotifications();
      txChar.addEventListener("characteristicvaluechanged", (e) => {
        const dec = new TextDecoder().decode(e.target.value).trim();
        if (dec) parseTelemetry(dec);
      });

      deviceRef.current = device;
      rxCharRef.current = rxChar;
      setConnected(true);
      setEspTargets(null);
      setTelemetry("Connected to ESP32_Wiffle_Pitcher");
    } catch (err) {
      setTelemetry("BLE Error: " + err.message);
    }
  }

  async function toggleArm(nextArmed) {
    setArmed(nextArmed);
    await sendCmd(`ARM:${nextArmed ? 1 : 0}`);
  }

  async function emergencyStop() {
    setArmed(false);
    await sendCmd("STOP");
  }

  async function selectPitch(code) {
    setCustomMode(false);
    setEspTargets(null);
    setPitch(code);
    await sendCmd(`PITCH:${code}`);
  }

  async function selectHand(hand) {
    setEspTargets(null);
    setHandedness(hand);
    await sendCmd(`HAND:${hand}`);
  }

  async function updateDistance(val) {
    const d = Number(val);
    setEspTargets(null);
    setDistance(d);
    await sendCmd(`DIST:${d}`);
  }

  async function updateIntensity(val) {
    const i = Number(val);
    setEspTargets(null);
    setIntensity(i);
    await sendCmd(`INT:${i.toFixed(2)}`);
  }

  async function updateCustomWheel(wheelKey, val) {
    const next = { ...customRpms, [wheelKey]: Math.min(MAX_RPM, Math.max(0, Number(val))) };
    setCustomMode(true);
    setEspTargets(null);
    setCustomRpms(next);
    await sendCmd(`RPM:${next.top},${next.left},${next.right}`);
  }

  const activePitchObj = PITCHES.find((p) => p.code === pitch);

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#0b0f17",
        color: "#e2e8f0",
        fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        padding: "20px 16px 40px",
      }}
    >
      <div style={{ maxWidth: 820, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>
        {/* Header & Safety Bar */}
        <header
          style={{
            background: "#111827",
            border: "1px solid #1e293b",
            borderRadius: 16,
            padding: 18,
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 14,
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  background: armed ? "#ef4444" : connected ? "#22c55e" : "#64748b",
                  boxShadow: armed ? "0 0 12px #ef4444" : "none",
                }}
              />
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, letterSpacing: "-0.01em" }}>
                Wiffle Pitcher BLE Console
              </h1>
            </div>
            <p style={{ margin: "6px 0 0", fontSize: 12.5, color: "#94a3b8", fontFamily: "ui-monospace, monospace" }}>
              {telemetry}
            </p>
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button
              onClick={connectBle}
              disabled={connected}
              style={{
                padding: "10px 16px",
                borderRadius: 10,
                border: "1px solid #334155",
                background: connected ? "#1e293b" : "#0284c7",
                color: "#fff",
                fontWeight: 600,
                fontSize: 13.5,
                cursor: connected ? "default" : "pointer",
                opacity: connected ? 0.75 : 1,
              }}
            >
              {connected ? "BLE Connected" : "Connect ESP32"}
            </button>

            <button
              onClick={() => toggleArm(!armed)}
              style={{
                padding: "10px 18px",
                borderRadius: 10,
                border: "none",
                background: armed ? "#b45309" : "#16a34a",
                color: "#fff",
                fontWeight: 700,
                fontSize: 13.5,
                cursor: "pointer",
              }}
            >
              {armed ? "DISARM MOTORS" : "ARM MOTORS"}
            </button>

            <button
              onClick={emergencyStop}
              style={{
                padding: "10px 16px",
                borderRadius: 10,
                border: "1px solid #991b1b",
                background: "#dc2626",
                color: "#fff",
                fontWeight: 700,
                fontSize: 13.5,
                cursor: "pointer",
              }}
            >
              STOP
            </button>
          </div>
        </header>

        {/* Live 3-Wheel RPM Telemetry */}
        <section
          style={{
            background: "#111827",
            border: "1px solid #1e293b",
            borderRadius: 16,
            padding: 18,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>
                3-Wheel Output ({handedness === "R" ? "Right-Handed" : "Left-Handed"} · {distance} ft)
              </h2>
              <span style={{ fontSize: 12, color: "#94a3b8" }}>
                {customMode
                  ? "Custom RPM profile active (Max 6,000 RPM)"
                  : `${activePitchObj?.label ?? pitch} — ${activePitchObj?.desc ?? ""}`}
              </span>
            </div>
            <span
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                padding: "4px 10px",
                borderRadius: 999,
                background: armed ? "rgba(239,68,68,0.15)" : "rgba(148,163,184,0.12)",
                color: armed ? "#fca5a5" : "#94a3b8",
                border: `1px solid ${armed ? "rgba(239,68,68,0.4)" : "rgba(148,163,184,0.2)"}`,
              }}
            >
              {armed ? "LIVE / ARMED" : "SAFE / DISARMED"}
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>
            <WheelMeter label="Top Wheel" rpm={displayedRpms.top} armed={armed} />
            <WheelMeter label="Left Wheel" rpm={displayedRpms.left} armed={armed} />
            <WheelMeter label="Right Wheel" rpm={displayedRpms.right} armed={armed} />
          </div>
        </section>

        {/* Handedness + Distance + Intensity */}
        <section
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: 16,
          }}
        >
          <div
            style={{
              background: "#111827",
              border: "1px solid #1e293b",
              borderRadius: 16,
              padding: 18,
            }}
          >
            <h2 style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 700 }}>Pitcher Handedness</h2>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {[
                { id: "R", title: "RHP", sub: "Right-Handed" },
                { id: "L", title: "LHP", sub: "Left-Handed" },
              ].map((h) => {
                const selected = handedness === h.id;
                return (
                  <button
                    key={h.id}
                    onClick={() => selectHand(h.id)}
                    style={{
                      padding: "12px 10px",
                      borderRadius: 12,
                      border: `1px solid ${selected ? "#38bdf8" : "#243044"}`,
                      background: selected ? "rgba(56,189,248,0.14)" : "#131924",
                      color: "#f8fafc",
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{h.title}</div>
                    <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 2 }}>{h.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div
            style={{
              background: "#111827",
              border: "1px solid #1e293b",
              borderRadius: 16,
              padding: 18,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: 14,
            }}
          >
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, marginBottom: 6 }}>
                <span style={{ fontWeight: 600 }}>Mound Distance</span>
                <strong style={{ color: "#38bdf8", fontVariantNumeric: "tabular-nums" }}>{distance} ft</strong>
              </div>
              <input
                type="range"
                min={10}
                max={40}
                step={1}
                value={distance}
                onChange={(e) => updateDistance(e.target.value)}
                style={{ width: "100%", accentColor: "#38bdf8", cursor: "pointer" }}
              />
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#64748b" }}>
                <span>10 ft</span>
                <span>25 ft</span>
                <span>40 ft (Max)</span>
              </div>
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, marginBottom: 6 }}>
                <span style={{ fontWeight: 600 }}>Speed / Intensity</span>
                <strong style={{ color: "#38bdf8", fontVariantNumeric: "tabular-nums" }}>
                  {Math.round(intensity * 100)}%
                </strong>
              </div>
              <input
                type="range"
                min={15}
                max={100}
                step={1}
                value={Math.round(intensity * 100)}
                onChange={(e) => updateIntensity(Number(e.target.value) / 100)}
                style={{ width: "100%", accentColor: "#38bdf8", cursor: "pointer" }}
              />
            </div>
          </div>
        </section>

        {/* Pitch Presets */}
        <section
          style={{
            background: "#111827",
            border: "1px solid #1e293b",
            borderRadius: 16,
            padding: 18,
          }}
        >
          <h2 style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 700 }}>Pitch Arsenal</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
            {PITCHES.map((p) => {
              const selected = !customMode && pitch === p.code;
              return (
                <button
                  key={p.code}
                  onClick={() => selectPitch(p.code)}
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    border: `1px solid ${selected ? "#38bdf8" : "#243044"}`,
                    background: selected ? "rgba(56,189,248,0.14)" : "#131924",
                    color: "#f8fafc",
                    cursor: "pointer",
                    textAlign: "left",
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontWeight: 700, fontSize: 15 }}>{p.label}</span>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        padding: "2px 8px",
                        borderRadius: 999,
                        background: "#0b0f17",
                        color: selected ? "#7dd3fc" : "#94a3b8",
                      }}
                    >
                      {p.tag}
                    </span>
                  </div>
                  <span style={{ fontSize: 12, color: "#94a3b8" }}>{p.desc}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Manual Per-Wheel RPM Override */}
        <section
          style={{
            background: "#111827",
            border: "1px solid #1e293b",
            borderRadius: 16,
            padding: 18,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Custom Wheel RPM (0 – 6,000)</h2>
            {customMode && (
              <button
                onClick={() => selectPitch(pitch)}
                style={{
                  padding: "5px 10px",
                  borderRadius: 8,
                  border: "1px solid #334155",
                  background: "#1e293b",
                  color: "#e2e8f0",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                Return to {pitch} Preset
              </button>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {[
              { key: "top", label: "Top Motor" },
              { key: "left", label: "Left Motor" },
              { key: "right", label: "Right Motor" },
            ].map((w) => (
              <div key={w.key}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}>
                  <span style={{ color: "#cbd5e1", fontWeight: 600 }}>{w.label}</span>
                  <span style={{ fontVariantNumeric: "tabular-nums", color: "#38bdf8", fontWeight: 700 }}>
                    {customRpms[w.key]} RPM
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={MAX_RPM}
                  step={50}
                  value={customRpms[w.key]}
                  onChange={(e) => updateCustomWheel(w.key, e.target.value)}
                  style={{ width: "100%", accentColor: "#38bdf8", cursor: "pointer" }}
                />
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}