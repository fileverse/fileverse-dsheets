import { coerceBlankPair } from "./blank";

export const SYMBOL = "<>";

export default function func(exp1, exp2) {
  const [a, b] = coerceBlankPair(exp1, exp2);
  return a !== b;
}

func.SYMBOL = SYMBOL;
