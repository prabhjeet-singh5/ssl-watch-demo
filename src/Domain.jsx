import { Fragment } from "react";

/** Lets long domains wrap after a dot instead of in the middle of a word. */
export default function Domain({ name }) {
  return name.split(".").map((part, i, all) => <Fragment key={i}>{part}{i < all.length - 1 && <>.<wbr /></>}</Fragment>);
}
