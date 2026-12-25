import clsx from "clsx";
import type { AriaAttributes, MouseEvent, ReactNode } from "react";
import { useAudioClip } from "@/hooks/useAudioClip";
import s from "./Button.module.css";

interface ButtonBaseProps extends AriaAttributes {
  children: ReactNode;
  className?: string;
  color?: "primary" | "secondary" | "tertiary" | "neutral" | "default";
  selected?: boolean;
  block?: boolean;
}

type ButtonProps = ButtonBaseProps & (
  | { onClick: (evt: MouseEvent<HTMLButtonElement>) => void; disabled?: boolean; href?: undefined }
  | { href: string; onClick?: never; disabled?: never }
);

export const Button = ({
  children,
  onClick,
  className,
  selected = false,
  disabled,
  block,
  color = "neutral",
  href,
  ...aria
}: ButtonProps) => {
  const playPressed = useAudioClip("/pressed.wav");
  const props = {
    ...aria,
    className: clsx(s.Button, className),
    "data-color": color,
    "data-block": block ? "" : undefined,
    "data-selected": selected ? "" : undefined,
  };

  if (href !== undefined) {
    return <a {...props} href={href} onClick={playPressed}>{children}</a>;
  }

  return (
    <button
      {...props}
      type="button"
      disabled={disabled}
      onClick={(event) => {
        if (!selected) playPressed();
        onClick(event);
      }}
    >
      {children}
    </button>
  );
};

export const ButtonLED = () => <span aria-hidden="true" className={s.LED} />;
