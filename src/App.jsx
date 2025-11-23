/*
Wegovy / Ozempic Weight Tracker
Single-file React component (default export) built with Tailwind CSS.

Dependencies (install in your project):
  npm install react react-dom recharts framer-motion lucide-react

Tailwind should be configured in your project (Vite / Create React App with Tailwind).

Features:
- LocalStorage persistence (key: 'wegovy-tracker:v1')
- Accepts decimal separators both ',' and '.' and stores with 2 decimal precision
- Add / Edit / Delete daily weigh-ins (one per date). Default date = today.
- Responsive, mobile-first UI (works great on iPhone 14 Pro and desktop)
- Interactive chart using Recharts with target reference line, area + line, tooltips
- Trend projection (simple linear trend) to estimate date reaching target
- Adjustable target weight (default 82 kg)
- Demo data toggle and CSV import/export
- Smooth UI animations with Framer Motion

Copy this file into a React app and render <App /> in your root.
*/

import React, { useEffect, useMemo, useState } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Area, ReferenceLine } from 'recharts';
import { motion } from 'framer-motion';
import { PlusCircle, Trash2, Edit3, Target, Download, Upload } from 'lucide-react';

// Helpers
const STORAGE_KEY = 'wegovy-tracker:v1';

function fmtNumberLocale(n) {
  // Format to 2 decimals, use user's locale (defaults to nb-NO style decimal comma if applicable)
  try {
    return new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  } catch (e) {
    return Number(n).toFixed(2);
  }
}

function parseWeightInput(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().replace(',', '.');
  // allow numbers with up to 2 decimals
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const parsed = parseFloat(s);
  if (Number.isNaN(parsed)) return null;
  // Round to 2 decimals
  return Math.round(parsed * 100) / 100;
}

function isoDate(d) {
  // return YYYY-MM-DD using local date components (avoid UTC shift)
  if (!d && d !== 0) return '';
  if (typeof d === 'string') {
    const m = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    // fallthrough to Date parsing for other string formats
  }
  const dt = new Date(d);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoLocal(iso) {
  if (!iso && iso !== 0) return new Date(NaN);
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(iso);
}

function daysBetween(aIso, bIso) {
  const a = parseIsoLocal(aIso);
  const b = parseIsoLocal(bIso);
  const diff = Math.round((b - a) / (1000 * 60 * 60 * 24));
  return diff;
}

function linearTrend(points) {
  // Simple linear regression on (x: dayIndex, y: weight)
  if (points.length < 2) return null;
  const xs = points.map((p, i) => i);
  const ys = points.map((p) => p.weight);
  const n = points.length;
  const sumX = xs.reduce((a, b) => a + b, 0);
  const sumY = ys.reduce((a, b) => a + b, 0);
  const sumXY = xs.reduce((a, b, i) => a + b * ys[i], 0);
  const sumX2 = xs.reduce((a, b) => a + b * b, 0);
  const denom = n * sumX2 - sumX * sumX;
  if (denom === 0) return null;
  const slope = (n * sumXY - sumX * sumY) / denom; // weight change per index (per point)
  const intercept = (sumY - slope * sumX) / n;
  return { slope, intercept };
}

// Sample demo data (10 days) for first-run preview
function sampleData() {
  const today = new Date();
  const arr = [];
  let w = 95.2;
  for (let i = 10; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    w = Math.max(80, Math.round((w - Math.random() * 0.6) * 100) / 100);
    arr.push({ date: isoDate(d), weight: w });
  }
  return arr;
}

export default function App() {
  // Data: array of {date: 'YYYY-MM-DD', weight: number}
  const [entries, setEntries] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed;
    } catch (e) {
      return [];
    }
  });

  const [target, setTarget] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY + ':target');
      if (!raw) return 82.0;
      const t = parseFloat(raw);
      return Number.isFinite(t) ? Math.round(t * 100) / 100 : 82.0;
    } catch (e) {
      return 82.0;
    }
  });

  // Input states
  const [dateInput, setDateInput] = useState(isoDate(new Date()));
  const [weightInput, setWeightInput] = useState('');
  const [editingDate, setEditingDate] = useState(null);
  const [error, setError] = useState('');
  const [showDemo, setShowDemo] = useState(entries.length === 0);

  useEffect(() => {
    // Save entries + target
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
      localStorage.setItem(STORAGE_KEY + ':target', String(target));
    } catch (e) {
      console.warn('Could not persist to localStorage', e);
    }
  }, [entries, target]);

  useEffect(() => {
    if (showDemo && entries.length === 0) {
      const data = sampleData();
      setEntries(data);
    }
  }, [showDemo]);

  const sorted = useMemo(() => {
    const arr = [...entries];
    arr.sort((a, b) => (a.date < b.date ? -1 : 1));
    return arr;
  }, [entries]);

  const firstWeight = sorted.length ? sorted[0].weight : null;
  const latest = sorted.length ? sorted[sorted.length - 1] : null;

  const stats = useMemo(() => {
    if (!latest) return {};
    const totalLoss = firstWeight !== null ? Math.round((firstWeight - latest.weight) * 100) / 100 : 0;
    const pctToTarget = Math.round(((latest.weight - target) / target) * 10000) / 100; // percent above target
    const days = daysBetween(sorted[0]?.date ?? latest.date, latest.date) + 1;
    const avgWeekly = days > 1 ? Math.round(((firstWeight - latest.weight) / (days / 7)) * 100) / 100 : 0;
    return { totalLoss, pctToTarget, days, avgWeekly };
  }, [sorted, target, firstWeight, latest]);

  const chartData = useMemo(() => {
    return sorted.map((p) => ({ date: p.date, label: parseIsoLocal(p.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), weight: p.weight }));
  }, [sorted]);

  const addOrUpdateEntry = () => {
    setError('');
    const parsed = parseWeightInput(weightInput);
    if (parsed === null) {
      setError('Vennligst skriv en vekt i formatet 90,25 eller 90.25 (opptil 2 desimaler)');
      return;
    }
    const dateIso = isoDate(dateInput);
    setEntries((prev) => {
      const idx = prev.findIndex((p) => p.date === dateIso);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { date: dateIso, weight: parsed };
        return copy;
      }
      return [...prev, { date: dateIso, weight: parsed }];
    });
    setWeightInput('');
    setEditingDate(null);
    setError('');
  };

  const startEdit = (d) => {
    const entry = entries.find((p) => p.date === d);
    if (!entry) return;
    setDateInput(entry.date);
    setWeightInput(fmtNumberLocale(entry.weight));
    setEditingDate(entry.date);
  };

  const removeEntry = (d) => {
    if (!confirm('Slett denne vekten?')) return;
    setEntries((prev) => prev.filter((p) => p.date !== d));
  };

  const clearAll = () => {
    if (!confirm('Slett alle oppføringer? Dette kan ikke angres.')) return;
    setEntries([]);
  };

  const exportCSV = () => {
    const rows = [['date', 'weight']];
    sorted.forEach((r) => rows.push([r.date, r.weight.toFixed(2)]));
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'weights.csv';
    a.click();
    URL.revokeObjectURL(url);
  };


  const regression = useMemo(() => {
    if (sorted.length < 2) return null;
    const pts = sorted.map((p) => ({ date: p.date, weight: p.weight }));
    return linearTrend(pts);
  }, [sorted]);

  const projection = useMemo(() => {
    if (!regression || !latest) return null;
    // slope is weight change per index (per day-index). Need to map index->days: our index step equals 1 per entry; entries may skip days — approximate per-day slope by computing slope / avgDaysPerEntry
    const n = sorted.length;
    const totalDays = daysBetween(sorted[0].date, sorted[n - 1].date) || 1;
    const avgDaysPerStep = totalDays / (n - 1);
    const slopePerEntry = regression.slope; // weight change per index
    const slopePerDay = slopePerEntry / avgDaysPerStep;
    if (slopePerDay >= 0) return { note: 'Ingen nedadgående trend (slope >= 0)' };
    const daysNeeded = Math.ceil((target - latest.weight) / slopePerDay); // slopePerDay negative, target - latest.weight likely negative if above target -> days positive
    const latestLocal = parseIsoLocal(latest.date);
    const targetDate = new Date(latestLocal);
    targetDate.setDate(latestLocal.getDate() + daysNeeded);
    return { slopePerDay, daysNeeded, targetDate: isoDate(targetDate) };
  }, [regression, latest, sorted, target]);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js')
        .then(registration => {
          registration.addEventListener('updatefound', () => {
            const newWorker = registration.installing;
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                // New content is available, notify user
                if (confirm('New version available! Would you like to update?')) {
                  window.location.reload();
                }
              }
            });
          });
        })
        .catch(error => console.log('Service worker registration failed:', error));
    }
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-br from-sky-50 to-white py-6 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto">
        <motion.header initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="mb-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">Weight Journey</h1>
              <p className="mt-1 text-sm text-slate-500">Log morning weigh-ins, see progress, and track toward your goal.</p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => setShowDemo((s) => !s)} className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-white shadow-sm hover:shadow-md border">
                Demo: {showDemo ? 'On' : 'Off'}
              </button>
              <button onClick={() => { navigator.vibrate?.(10); }} title="Tiny haptic" className="p-2 rounded-lg bg-white border shadow-sm">⚡</button>
            </div>
          </div>
        </motion.header>

        <motion.section initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
          <div className="bg-white rounded-2xl shadow-md p-4 sm:p-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-500">Date</label>
                <input value={dateInput} onChange={(e) => setDateInput(e.target.value)} type="date" className="mt-1 w-full rounded-xl border px-3 py-2" />
              </div>

              <div>
                <label className="block text-xs text-slate-500">Weight (kg)</label>
                <input value={weightInput} onChange={(e) => setWeightInput(e.target.value)} placeholder="e.g. 90,25" className="mt-1 w-full rounded-xl border px-3 py-2 text-right font-medium" />
              </div>

              <div className="sm:col-span-3 flex items-center gap-2 mt-2">
                <button onClick={addOrUpdateEntry} className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-green-500 text-white shadow hover:brightness-105">
                  <PlusCircle size={18} /> Add / Update
                </button>
              </div>

              {error && <div className="sm:col-span-3 text-sm text-red-600">{error}</div>}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white rounded-2xl shadow-md p-4">
              <h3 className="text-sm font-semibold text-slate-700">Progress</h3>
              <div style={{ height: 300 }} className="mt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 8, right: 12, left: -8, bottom: 8 }}>
                    <defs>
                      <linearGradient id="g1" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopOpacity={0.35} stopColor="#10b981" />
                        <stop offset="100%" stopOpacity={0.02} stopColor="#10b981" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis domain={[dataMin => Math.floor(dataMin - 2), dataMax => Math.ceil(dataMax + 2)]} tick={{ fontSize: 12 }} />
                    <Tooltip formatter={(val) => fmtNumberLocale(val)} labelFormatter={(lab) => lab} />
                    <Area type="monotone" dataKey="weight" strokeWidth={0} fill="url(#g1)" />
                    <Line type="monotone" dataKey="weight" stroke="#059669" strokeWidth={3} dot={{ r: 3 }} />
                    <ReferenceLine y={target} label={{ value: `Target ${fmtNumberLocale(target)} kg`, position: 'right', fill: '#065f46' }} stroke="#065f46" strokeDasharray="4 4" />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-slate-50">
                  <div className="text-xs text-slate-500">Latest</div>
                  <div className="mt-1 font-bold text-lg">{latest ? fmtNumberLocale(latest.weight) + ' kg' : '—'}</div>
                  <div className="text-sm text-slate-500">{latest ? parseIsoLocal(latest.date).toLocaleDateString() : ''}</div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50">
                  <div className="text-xs text-slate-500">Since start</div>
                  <div className="mt-1 font-bold text-lg">{stats.totalLoss ? fmtNumberLocale(stats.totalLoss) + ' kg' : '—'}</div>
                  <div className="text-sm text-slate-500">over {stats.days ?? '—'} days</div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50">
                  <div className="text-xs text-slate-500">Avg weekly</div>
                  <div className="mt-1 font-bold text-lg">{stats.avgWeekly ? fmtNumberLocale(stats.avgWeekly) + ' kg' : '—'}</div>
                  <div className="text-sm text-slate-500">avg loss per week</div>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-3">
                <div className="flex-1">
                  <label className="block text-xs text-slate-500">Target weight (kg)</label>
                  <input value={String(target)} onChange={(e) => setTarget(parseFloat(e.target.value) || 0)} type="number" step="0.01" className="mt-1 w-full rounded-xl border px-3 py-2" />
                </div>

                <div className="w-40 p-3 rounded-xl bg-gradient-to-r from-amber-50 to-white border">
                  <div className="text-xs text-slate-500">Progress to target</div>
                  <div className="mt-1 text-lg font-semibold">{latest ? Math.max(0, Math.round(((firstWeight - latest.weight) / (firstWeight - target || 1)) * 100)) + '%' : '—'}</div>
                </div>
              </div>

              <div className="mt-4">
                <h4 className="text-sm font-medium text-slate-700">Projection</h4>
                <p className="mt-2 text-sm text-slate-600">
                  {projection ? (
                    projection.note ? (
                      <span>{projection.note}</span>
                    ) : (
                      <span>Estimated date to reach <strong>{fmtNumberLocale(target)} kg</strong>: <strong>{projection.targetDate}</strong> (based on linear trend)</span>
                    )
                  ) : (
                    <span>Not enough data for a projection yet — add at least two weigh-ins on different days.</span>
                  )}
                </p>
              </div>
            </div>

            <aside className="bg-white rounded-2xl shadow-md p-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <Target size={20} />
                <div>
                  <div className="text-xs text-slate-500">Goal</div>
                  <div className="font-semibold">{fmtNumberLocale(target)} kg</div>
                </div>
              </div>

              <div className="border-t pt-3">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <div>Entries</div>
                  <div className="text-slate-700 font-semibold">{entries.length}</div>
                </div>

                <div className="mt-3 space-y-2 max-h-72 overflow-auto">
                  {sorted.length === 0 ? (
                    <div className="text-sm text-slate-400">Ingen oppføringer enda</div>
                  ) : (
                    sorted.slice().reverse().map((e) => (
                      <div key={e.date} className="flex items-center gap-3 justify-between rounded-lg p-2 hover:bg-slate-50">
                        <div>
                          <div className="text-sm font-medium">{parseIsoLocal(e.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</div>
                          <div className="text-xs text-slate-500">{fmtNumberLocale(e.weight)} kg</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button onClick={() => startEdit(e.date)} className="p-2 rounded-lg border bg-white"><Edit3 size={14} /></button>
                          <button onClick={() => removeEntry(e.date)} className="p-2 rounded-lg border bg-white text-red-500"><Trash2 size={14} /></button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="mt-3 flex gap-2">
                  <button onClick={clearAll} className="flex-1 px-3 py-2 rounded-xl border text-sm">Clear all</button>
                  <button onClick={() => { setEntries([]); setShowDemo(true); }} className="px-3 py-2 rounded-xl bg-white border text-sm">Reset to demo</button>
                </div>

                <div className="mt-3 text-xs text-slate-400">Tip: Weigh in every morning, and tap "Add / Update". You can import/export CSVs for backup.</div>
              </div>
            </aside>
          </div>
        </motion.section>

        <footer className="mt-6 text-center text-xs text-slate-500">Built with care — responsibly track progress and consult your healthcare provider for medical advice.</footer>
      </div>
    </div>
  );
}
