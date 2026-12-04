import type { ScratchVM } from "./main";

// A number or text typed into a block is edited in an <input> that Blockly
// lays over the field while its editor is open. The editor stays open until
// Enter or a click elsewhere on the scripts area, so a kid who types a number
// and presses the green flag leaves it open, and tapping the number again
// put the caret in it instead of selecting it: 2, then 4, became 24.

const openFieldInput = () => {
  const div = document.querySelector<HTMLElement>(".blocklyWidgetDiv");

  if (!div || div.style.display === "none") return null;

  return div.querySelector<HTMLInputElement>("input.blocklyHtmlInput");
};

// Finishes an open field editor exactly as Enter does (Blockly's own Enter
// handler on the input): the typed value is kept and the editor, and the
// number pad on touch, close.
const finishFieldEditing = () => {
  openFieldInput()?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
};

// The green flag and the stop sign (the GUI's buttons, and the player's
// flag) finish the field first, so the run starts with the editor closed.
// The VM's methods are wrapped, not its runtime's events, so a program's own
// "stop all" never closes an editor a kid is typing in.
export const finishFieldEditingOnRun = (vm: ScratchVM) => {
  const { greenFlag, stopAll } = vm;

  vm.greenFlag = () => {
    finishFieldEditing();
    greenFlag.call(vm);
  };
  vm.stopAll = () => {
    finishFieldEditing();
    stopAll.call(vm);
  };
};

// Tapping or clicking a field whose editor was left open, but no longer has
// the focus, selects its whole value, as opening the field afresh does, so
// what is typed next replaces it. A tap or click while the editor has the
// focus places the caret as before, and a drag across the text keeps the
// part it selected.
export const selectFieldOnReturn = () => {
  let returning: HTMLInputElement | null = null;

  document.addEventListener(
    "pointerdown",
    (event) => {
      const input = openFieldInput();

      returning = input && event.target === input && document.activeElement !== input ? input : null;
    },
    true,
  );
  document.addEventListener(
    "click",
    (event) => {
      const input = returning;

      returning = null;
      if (!input || event.target !== input || openFieldInput() !== input) return;
      if (input.selectionStart === input.selectionEnd) input.select();
    },
    true,
  );
};
