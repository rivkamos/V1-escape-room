import type { ComponentType } from "react";
import type { PuzzleType, PuzzleView } from "../../shared/puzzles";
import { texts } from "../../texts";
import styles from "./puzzles.module.css";
import { TextPuzzle } from "./text-puzzle";
import { SafePuzzle } from "./safe-puzzle";
import { ImageClickPuzzle } from "./image-click-puzzle";
import { ChoicePuzzle } from "./choice-puzzle";
import { OrderPuzzle } from "./order-puzzle";
import type { PuzzleProps } from "./types";

export type { PuzzleProps } from "./types";

/**
 * The component that shows each puzzle type. To add a type, add its view to `PuzzleView`
 * (src/shared/puzzles.ts), its server definition (src/server/modules/puzzles/types/), and its
 * component here. A type without a component shows `texts.puzzle.unsupported`.
 */
type PuzzleComponents = {
  [T in PuzzleView["type"]]: ComponentType<PuzzleProps<Extract<PuzzleView, { type: T }>>>;
};

const components: PuzzleComponents = {
  text: TextPuzzle,
  interactive: SafePuzzle,
  image_click: ImageClickPuzzle,
  choice: ChoicePuzzle,
  order: OrderPuzzle,
};

const byType = components as Partial<Record<PuzzleType, ComponentType<PuzzleProps>>>;

/** Shows `props.puzzle` with the component for its type. */
export function PuzzleInteraction(props: PuzzleProps) {
  const Component = byType[props.puzzle.type];
  if (!Component) return <p className={styles.hint}>{texts.puzzle.unsupported}</p>;
  return <Component {...props} />;
}
