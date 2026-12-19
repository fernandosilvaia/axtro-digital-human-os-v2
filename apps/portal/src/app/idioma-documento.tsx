"use client";

import { useEffect } from "react";

// O layout raiz declara pt-BR para todo o portal. As páginas públicas em
// outros idiomas corrigem o idioma do documento depois da hidratação. Sem
// JavaScript, o atributo lang do contêiner da página já cobre o conteúdo.
export function DocumentLanguage({ lang }: { lang: string }) {
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.lang;
    root.lang = lang;
    return () => { root.lang = previous; };
  }, [lang]);
  return null;
}
