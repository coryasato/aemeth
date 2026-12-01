import { Schema } from "effect";

/**
 * Which theme the app is drawn in: the system's, or Vellum (light) or Obsidian (dark) whatever
 * the system says. Chosen by the owner in M3 Part D, in place of design decision 13's "no toggle".
 */
export const Theme = Schema.Literals(["System", "Light", "Dark"]);
export type Theme = typeof Theme.Type;

/** The theme the switcher gives next: System, then Light, then Dark, then System again. */
export const nextTheme = (theme: Theme): Theme =>
  theme === "System" ? "Light" : theme === "Light" ? "Dark" : "System";

/** What the switcher says the theme is, and what pressing it does. */
export const themeLabel = (theme: Theme): string =>
  `Theme: ${theme === "System" ? "as the system" : theme === "Light" ? "light" : "dark"}. Switch to ${
    nextTheme(theme) === "System" ? "the system's" : nextTheme(theme).toLowerCase()
  }`;

/** The value saved between visits, read back: anything else is the system's. */
export const savedTheme = (text: string | null): Theme =>
  Schema.is(Theme)(text) ? text : "System";
