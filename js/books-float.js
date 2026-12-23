(function () {
  const root = document.getElementById("books-float");
  if (!root) return;
  const card = document.getElementById("books-float-card");
  const toggle = root.querySelector(".books-float-toggle");
  const close = root.querySelector(".books-float-close");
  const topButton = root.querySelector(".books-float-top");
  const key = "oncodebooks-float-closed";
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const narrow = window.matchMedia("(max-width: 650px)");

  function setOpen(open) {
    card.hidden = !open;
    toggle.hidden = open;
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
  }

  const closedToday = localStorage.getItem(key) === today;
  setOpen(!closedToday && !narrow.matches);

  function collapse() {
    localStorage.setItem(key, today);
    setOpen(false);
    toggle.focus();
  }

  card.addEventListener("click", collapse);
  close.addEventListener("click", function (event) {
    event.stopPropagation();
    collapse();
  });
  toggle.addEventListener("click", function () {
    localStorage.removeItem(key);
    setOpen(true);
    close.focus();
  });
  topButton.addEventListener("click", function () {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
})();
