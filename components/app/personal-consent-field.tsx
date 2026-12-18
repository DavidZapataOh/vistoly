"use client";

import Link from "next/link";

type PersonalConsentFieldProps = {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  error: string | null;
};

export function PersonalConsentField({ id, checked, onChange, error }: PersonalConsentFieldProps) {
  return (
    <div>
      <div className="flex min-h-[48px] items-start gap-3">
        <input
          id={id}
          name="datos_personales"
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="mt-1 size-5 shrink-0 accent-petroleo"
        />
        <label htmlFor={id} className="text-[15px] leading-snug text-tinta">
          Autorizo a Vistoly a guardar mis respuestas y mi diagnóstico según la{" "}
          <Link
            href="/privacidad"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-petroleo underline underline-offset-2"
          >
            Política de privacidad
          </Link>
          . Puedo consultar, corregir o pedir que borren mis datos cuando quiera.
        </label>
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-[14px] leading-snug text-alerta">
          {error}
        </p>
      ) : null}
    </div>
  );
}
