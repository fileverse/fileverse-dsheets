import { toNumber } from "./../../helper/number";
import { ERROR_VALUE } from "./../../error";
import { DIV0_ERROR_VALUE } from "./../../helper/error-values";

export const SYMBOL = "/";

export default function func(first, ...rest) {
  const result = rest.reduce(
    (acc, value) => acc / toNumber(value),
    toNumber(first)
  );

  // The error object, not a throw: a throw would end the whole formula, so
  // IFERROR(1/0, "ok") could not catch it. Google also gives #DIV/0! for -1/0.
  if (result === Infinity || result === -Infinity) {
    return DIV0_ERROR_VALUE;
  }
  if (isNaN(result)) {
    return ERROR_VALUE;
    // throw Error(ERROR_VALUE);
  }

  return result;
}

func.SYMBOL = SYMBOL;
