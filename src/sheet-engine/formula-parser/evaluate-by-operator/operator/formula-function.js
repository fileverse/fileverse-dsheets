import * as formulajs from "@fileverse-dev/formulajs";
import SUPPORTED_FORMULAS from "./../../supported-formulas";
import { ERROR_NAME } from "./../../error";
import en from "./../../../core/locale/en";
import { coerceBlankArgs } from "./blank";
import {
  NUM_ERROR_VALUE,
  REF_ERROR_VALUE,
  VALUE_ERROR_VALUE,
} from "./../../helper/error-values";

export const SYMBOL = SUPPORTED_FORMULAS;

const FUNCTIONLIST_MAP_EN = (en.functionlist || []).reduce((acc, item) => {
  if (item?.n) {
    acc[item.n.toUpperCase()] = item;
  }
  return acc;
}, Object.create(null));

export default function func(symbol) {
  return function __formulaFunction(...params) {
    symbol = symbol.toUpperCase();

    // formulajs parses a blank as date serial 0; a blank is not a date.
    if (symbol === "ISDATE" && params[0] == null) {
      return false;
    }
    // formulajs reads VALUE("x") as 0 (it strips up to three non-digits from
    // each end). Text with no digit at all is #VALUE!.
    if (
      symbol === "VALUE" &&
      typeof params[0] === "string" &&
      params[0].trim() !== "" &&
      !/\d/.test(params[0])
    ) {
      return VALUE_ERROR_VALUE;
    }
    params = coerceBlankArgs(symbol, params);

    const symbolParts = symbol.split(".");
    let foundFormula = false;
    let result;

    if (symbolParts.length === 1) {
      if (formulajs[symbolParts[0]]) {
        foundFormula = true;
        const functionDetails = FUNCTIONLIST_MAP_EN[symbolParts[0]] || null;
        result = formulajs[symbolParts[0]](...params);
      }
    } else {
      const length = symbolParts.length;
      let index = 0;
      let nestedFormula = formulajs;

      while (index < length) {
        nestedFormula = nestedFormula[symbolParts[index]];
        index++;

        if (!nestedFormula) {
          nestedFormula = null;
          break;
        }
      }
      if (nestedFormula) {
        foundFormula = true;
        const functionDetails = FUNCTIONLIST_MAP_EN[symbolParts[0]] || null;
        result = nestedFormula(...params);
      }
    }

    if (!foundFormula) {
      throw Error(ERROR_NAME);
    }

    // formulajs gives #REF! for an index past the range; Google gives #NUM!.
    if (symbol === "INDEX" && result === REF_ERROR_VALUE) {
      return NUM_ERROR_VALUE;
    }

    return result;
  };
}

func.isFactory = true;
func.SYMBOL = SYMBOL;
