import { redact } from './record';

export type Outcome = {
  title: string;
  result: 'PASS' | 'FAIL' | 'FLAKY' | 'BLOCKED' | 'NOT RUN';
  reason: string;
};

type ReportTest = {
  status: string;
  annotations?: { type: string; description?: string }[];
  results?: { error?: { message?: string } }[];
};
type ReportSuite = {
  title: string;
  specs?: { title: string; tests?: ReportTest[] }[];
  suites?: ReportSuite[];
};

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

const firstLine = (text: string) =>
  redact(text.replace(ANSI, '').split('\n')[0].trim());

function outcomeOf(title: string, t: ReportTest): Outcome {
  if (t.status === 'expected') return { title, result: 'PASS', reason: '' };
  if (t.status === 'flaky') return { title, result: 'FLAKY', reason: '' };
  if (t.status === 'skipped') {
    const why =
      t.annotations?.find((a) => a.type === 'skip')?.description ?? '';
    return {
      title,
      result: why.startsWith('BLOCKED') ? 'BLOCKED' : 'NOT RUN',
      reason: firstLine(why),
    };
  }
  const error = [...(t.results ?? [])].reverse().find((r) => r.error)?.error;
  return { title, result: 'FAIL', reason: firstLine(error?.message ?? '') };
}

export function outcomesOf(report: { suites?: ReportSuite[] }): Outcome[] {
  const out: Outcome[] = [];
  const walk = (suite: ReportSuite, titles: string[]) => {
    for (const spec of suite.specs ?? [])
      for (const t of spec.tests ?? [])
        out.push(outcomeOf([...titles, spec.title].join(' '), t));
    for (const s of suite.suites ?? []) walk(s, [...titles, s.title]);
  };
  for (const s of report.suites ?? []) walk(s, []);
  return out;
}
