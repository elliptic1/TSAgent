// Empties each field of a frame that still holds the password that was just typed.
(() => {
  const forget = (password, root) => {
    for (const element of root.querySelectorAll("*")) {
      if (element.shadowRoot) forget(password, element.shadowRoot);
      if (element.localName !== "input" || element.value !== password) continue;
      element.value = "";
      element.dispatchEvent(new Event("input", { bubbles: true }));
    }
  };
  return (password) => forget(password, document);
})();
