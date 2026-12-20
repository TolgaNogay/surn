"use client";

import { DIconEye, DIconEyeOff } from "@dokedu/icons/react";
import { useState } from "react";
import { Field, type FieldProps } from "@/components/field";

export function PasswordInput(props: Omit<FieldProps, "type" | "action">) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? DIconEyeOff : DIconEye;
  return (
    <Field
      {...props}
      type={visible ? "text" : "password"}
      autoCapitalize="none"
      spellCheck={false}
      className="pr-11"
      action={
        <button
          type="button"
          onClick={() => setVisible(!visible)}
          aria-label={`${props.label}: ${visible ? "gizle" : "göster"}`}
          className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Icon className="size-4" />
        </button>
      }
    />
  );
}
