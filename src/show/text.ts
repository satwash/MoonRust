// Lines of the viewer: made safe to show, cut to the width, then coloured.
import { stripVTControlCharacters } from "node:util";
import { redactHome, redactKeys } from "../state/files.ts";

const CODES = { bold: 1, red: 31, green: 32, yellow: 33, cyan: 36 };

export interface Line {
  text: string;
  colour?: keyof typeof CODES;
}

/** No control characters (a log can hold anything), home as ~, keys redacted. */
export function safeText(text: string, secrets: string[] = []): string {
  const plain = stripVTControlCharacters(text).replaceAll("\t", "  ").replaceAll(/\p{Cc}/gu, "");
  return redactHome(redactKeys(plain, secrets));
}

/** Redacted before it is cut, so no part of a key is left at the edge. */
export function paint({ text, colour }: Line, width: number, secrets: string[] = []): string {
  const cut = [...safeText(text, secrets)].slice(0, width).join("");
  return colour === undefined ? cut : `\x1b[${CODES[colour]}m${cut}\x1b[0m`;
}

export interface Section {
  title: string;
  /** Always shown, from the top. */
  head: Line[];
  /** The newest last; as many as fit are shown. */
  tail: Line[];
}

export function fit({ title, head, tail }: Section, height: number): Line[] {
  const top: Line[] = [{ text: `── ${title} ──`, colour: "cyan" as const }, ...head].slice(0, height);
  const room = height - top.length;
  return room > 0 ? [...top, ...tail.slice(-room)] : top;
}

export function clock(time: string | Date | undefined | null): string {
  const date = new Date(time ?? Number.NaN);
  return Number.isNaN(date.getTime()) ? "MISSING" : date.toTimeString().slice(0, 8);
}

export function duration(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const two = (value: number): string => String(value).padStart(2, "0");
  if (whole >= 3600) return `${Math.floor(whole / 3600)}h${two(Math.floor((whole % 3600) / 60))}m`;
  if (whole >= 60) return `${Math.floor(whole / 60)}m${two(whole % 60)}s`;
  return `${whole}s`;
}
