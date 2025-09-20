import { NextResponse } from 'next/server';
import path from 'node:path';
import fs from 'node:fs/promises';

const DATA_DIR = path.join(process.cwd(), '.data');
const DATA_FILE = path.join(DATA_DIR, 'reports.json');

async function ensureStore() {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
  } catch {}
  try {
    await fs.access(DATA_FILE);
  } catch {
    await fs.writeFile(DATA_FILE, JSON.stringify([]), 'utf-8');
  }
}

async function readReports() {
  await ensureStore();
  const raw = await fs.readFile(DATA_FILE, 'utf-8');
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

async function writeReports(reports) {
  await ensureStore();
  await fs.writeFile(DATA_FILE, JSON.stringify(reports, null, 2), 'utf-8');
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const candidate = searchParams.get('candidate');
  const limit = parseInt(searchParams.get('limit') || '50', 10);
  const reports = await readReports();
  let result = reports.sort((a, b) => (new Date(b.createdAt)) - (new Date(a.createdAt)));
  if (candidate) {
    result = result.filter(r => (r.candidateName || '').toLowerCase() === candidate.toLowerCase());
  }
  return NextResponse.json({ ok: true, count: Math.min(result.length, limit), reports: result.slice(0, limit) });
}

export async function POST(request) {
  try {
    const body = await request.json();
    const {
      candidateName = '',
      durationSeconds = 0,
      integrityScore = 100,
      events = [],
      meta = {}
    } = body || {};

    const report = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      candidateName,
      durationSeconds,
      integrityScore,
      events,
      counts: events.reduce((acc, e) => { acc[e.type] = (acc[e.type] || 0) + 1; return acc; }, {}),
      createdAt: new Date().toISOString(),
      meta,
    };

    const reports = await readReports();
    reports.push(report);
    await writeReports(reports);

    return NextResponse.json({ ok: true, report }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e?.message || 'Unknown error' }, { status: 400 });
  }
}