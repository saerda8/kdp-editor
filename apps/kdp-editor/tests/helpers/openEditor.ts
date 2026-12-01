import { fireEvent, screen } from "@testing-library/react";

export function openEditorFromShelf() {
  fireEvent.click(screen.getByRole("button", { name: "Writing" }));
}
