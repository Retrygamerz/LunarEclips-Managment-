import { commandPrefix } from "../bot/commands.js";

export function parsePrefixCommand(content: string) {
  if (!content.startsWith(commandPrefix)) return null;
  const [name, ...args] = content.slice(commandPrefix.length).trim().split(/\s+/);
  if (!name) return null;
  return { name: name.toLowerCase(), args };
}

export function parseMemberId(input: string | undefined) {
  if (!input) return null;
  const match = input.match(/^<@!?(\d{17,20})>$/) ?? input.match(/^(\d{17,20})$/);
  return match?.[1] ?? null;
}

export function parseRoleId(input: string | undefined) {
  if (!input) return null;
  const match = input.match(/^<@&(\d{17,20})>$/) ?? input.match(/^(\d{17,20})$/);
  return match?.[1] ?? null;
}

export function parseChannelId(input: string | undefined) {
  if (!input) return null;
  const match = input.match(/^<#(\d{17,20})>$/) ?? input.match(/^(\d{17,20})$/);
  return match?.[1] ?? null;
}
