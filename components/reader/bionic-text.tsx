import { memo } from "react";
import { bionic } from "@/lib/bionic";
export const BionicText = memo(function BionicText({
  text,
  enabled,
  intensity,
}: {
  text: string;
  enabled: boolean;
  intensity: number;
}) {
  if (!enabled) return <>{text}</>;
  return (
    <>
      {bionic(text, intensity).map((segment, index) =>
        segment.bold ? (
          <span key={index} className="font-bold" data-bionic="true">
            {segment.text}
          </span>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
});
