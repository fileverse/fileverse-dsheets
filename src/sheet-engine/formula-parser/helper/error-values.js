import * as formulajs from "@fileverse-dev/formulajs";

/**
 * The error objects formulajs hands out. ISERROR, IFERROR and the other error
 * tests compare by identity, so an error made anywhere else is not caught by
 * them. formulajs does not export these, so each is taken from a call that is
 * known to return it.
 */
export const DIV0_ERROR_VALUE = formulajs.MOD(1, 0);
export const VALUE_ERROR_VALUE = formulajs.ABS("a");
export const NUM_ERROR_VALUE = formulajs.SQRT(-1);
export const REF_ERROR_VALUE = formulajs.INDEX([[1]], 5, 1);

/** The first error among `params`, or undefined. */
export function firstErrorOf(params) {
  for (let i = 0; i < params.length; i += 1) {
    if (params[i] instanceof Error) return params[i];
  }
  return undefined;
}
