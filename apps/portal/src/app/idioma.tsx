import { HOME_PATH, HTML_LANG, LOCALES, LOCALE_LABEL, type Locale } from "../lib/i18n/region";
import "./idioma.css";

const NAME: Record<Locale, string> = { pt: "Idioma", en: "Language", es: "Idioma" };

// A escolha explícita viaja em ?lang= e é lembrada pelo proxy nas páginas
// iniciais. Nas demais páginas o link é direto, sem gravar preferência.
export function LanguageSwitcher({ current, paths = HOME_PATH, remember = true }: {
  current: Locale, paths?: Readonly<Record<Locale, string>>, remember?: boolean,
}) {
  return (
    <div className="language-switch" role="group" aria-label={NAME[current]}>
      {LOCALES.map(locale => locale === current
        ? <span key={locale} aria-current="true" lang={HTML_LANG[locale]} title={LOCALE_LABEL[locale]}>{locale.toUpperCase()}</span>
        : <a key={locale} href={paths[locale] + (remember ? "?lang=" + locale : "")} hrefLang={HTML_LANG[locale]} lang={HTML_LANG[locale]}
            aria-label={LOCALE_LABEL[locale]} title={LOCALE_LABEL[locale]}>{locale.toUpperCase()}</a>)}
    </div>
  );
}
