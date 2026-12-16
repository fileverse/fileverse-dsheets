import { parityCase, type ParityCase } from '../model';

export const PCT_CASES: ParityCase[] = [
  parityCase({
    id: 'PCT-01',
    title: 'typed percentages',
    ticket: 'TEC-2129',
    steps: ['5%', '5.5%', '-2%', '50 %', '5%%'].map((text, i) => ({
      do: 'type',
      at: `A${i + 1}`,
      text,
    })),
    read: ['A1:A5'],
  }),
];
