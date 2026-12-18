export const SYMBOL = "&";

export default function func(...params) {
  // A blank cell joins as empty text.
  return params.reduce((acc, value) => acc + (value == null ? "" : value.toString()), "");
}

func.SYMBOL = SYMBOL;
