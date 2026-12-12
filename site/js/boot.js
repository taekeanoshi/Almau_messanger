// Выполняется до отрисовки: отмечает, какую страницу показать, чтобы при открытии /pricing
// не мелькала главная (без этого вёрстка прыгает — плохо для пользователя и для Lighthouse).
document.documentElement.dataset.page = (location.hash.length > 1 && /^#[a-z]/.test(location.hash)
  ? location.hash.slice(1) : location.pathname.replace(/^\/+/, "")).split("/")[0] || "home";
