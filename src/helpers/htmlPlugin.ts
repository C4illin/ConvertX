import { html as rawHtml, type HtmlOptions } from "@elysia/html";
import type { Elysia } from "elysia";

/**
 * Typed wrapper around @elysia/html's html() plugin.
 *
 * The 2.0.0-rc.0 plugin's bundled return type adds its `html`/`stream` context helpers as
 * plugin-scope derive. Under elysia 2.0.0-rc.10 that derive lands in the consuming app's last type
 * parameter, which @elysia/eden@2.0.0-rc.2's App constraint pins to its default — so any app using
 * the plugin stops type-checking with eden. No handler in this app uses the context helpers
 * (responses rely on the plugin's autoDetect), so the wrapper types the plugin as a plain
 * all-defaults Elysia instance and .use() merges nothing into the app's type parameters. The
 * runtime plugin is untouched; only the type is narrowed. Remove the cast once the plugin's typings
 * match the elysia rc in use.
 */
export const html = rawHtml as unknown as (options?: HtmlOptions) => Elysia;
