import { Fragment, memo, useMemo } from "react";
import { bionic } from "@/lib/bionic";
import { bionicChunks } from "@/lib/reader-rendering";
import { useDeferredFormatting } from "@/components/reader/reader-viewport";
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
  if (text.length > 8000)
    return <ChunkedBionic text={text} intensity={intensity} />;
  return (
    <>
      {bionic(text, intensity).map((segment, index) =>
        segment.bold ? (
          <span key={index} className="font-bold" data-bionic="true">
            {segment.text}
          </span>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </>
  );
});

function ChunkedBionic({
  text,
  intensity,
}: {
  text: string;
  intensity: number;
}) {
  const chunks = useMemo(() => bionicChunks(text), [text]);
  return chunks.map((chunk, index) => (
    <BionicChunk
      key={index}
      text={chunk}
      intensity={intensity}
      first={index === 0}
    />
  ));
}

const BionicChunk = memo(function BionicChunk({
  text,
  intensity,
  first,
}: {
  text: string;
  intensity: number;
  first: boolean;
}) {
  const { ref, ready } = useDeferredFormatting<HTMLSpanElement>(first);
  return (
    <span ref={ref}>
      {ready
        ? bionic(text, intensity).map((segment, index) =>
            segment.bold ? (
              <span key={index} className="font-bold" data-bionic="true">
                {segment.text}
              </span>
            ) : (
              <Fragment key={index}>{segment.text}</Fragment>
            ),
          )
        : text}
    </span>
  );
});
