# Contributing web translations

The web app uses i18next and react-i18next. The dictionaries live in
[the locales directory](../web/src/i18n/locales/). English (`en.json`) is the
default and fallback. Spanish (`es.json`) is the other bundled locale.

[config.ts](../web/src/i18n/config.ts) imports the dictionaries and registers each
under `resources.<locale>.translation`. The browser entry point
[main.tsx](../web/src/main.tsx) and [test setup](../web/src/test/setup.ts) both
import this configuration so components can resolve translations.

## Translate a key

1. Find the key in `en.json` and edit the corresponding value in the target
   dictionary. Preserve the nested structure and use snake_case for new keys.
2. For new UI copy, add the key to every bundled dictionary and call it from the
   component with `useTranslation()` and `t("catalog.copied_toast")` (using your
   new key in place of the example).
3. Preserve placeholder names and braces such as `{{count}}`. Pass the matching
   values to `t` and keep any plural variants required by the target language.
   Translate button text, accessible labels, and tooltips where applicable.

## Add a locale

1. Copy `en.json` to a file named for the new locale, such as `fr.json`, and
   translate the values.
2. Import the new JSON in `config.ts` and add `fr: { translation: fr }` to
   `resources`. Keep `lng` and `fallbackLng` set to English unless the product
   defaults are changing.
3. Update [LanguageSwitcher](../web/src/components/LanguageSwitcher.tsx). It
   currently toggles between English and Spanish and uses `language.switch_to`
   for the button text, title, and accessible name. For three or more languages,
   use a labeled selector listing all supported locales, reflect the active
   language, and call `i18n.changeLanguage(locale)` on selection. Update the
   switcher translations to match the new control.
4. Run `pnpm --filter @mindvault/web test` and try the switcher in the browser.
   Check that every locale is reachable, interpolated text displays correctly,
   and missing translations fall back to English. Review the
   [bundle analysis](bundle-analysis.md) when adding dictionaries, since the
   static imports ship with the web bundle.
