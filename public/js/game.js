document.addEventListener("DOMContentLoaded", () => {
  try {
    const elements = [
      document.getElementById("menu"),
      document.getElementById("delete"),
      document.getElementById("off"),
      document.getElementById("delete-status"),
      document.getElementById("off-status"),
    ];
    elements[1].addEventListener("click", async () => {
      const result = await fetch("/game/delete", { method: "GET" });
      if (result !== 200) {
        elements[3].textContent = "Успешно сохранено!";
        elements[3].classList.add("success");
      } else {
        elements[3].textContent =
          "Не удалось отправить данные. Попробуйте ещё раз.";
        elements[3].classList.add("error");
      }
      setTimeout(function () {
        elements[3].classList.remove("error");
        elements[3].classList.remove("success");
        elements[3].textContent = "";
      }, 1500);
    });
    elements[2].addEventListener("click", async () => {
      const result = await fetch("/game/off", { method: "GET" });
      if (result !== 200) {
        elements[4].textContent = "Успешно сохранено!";
        elements[4].classList.add("success");
      } else {
        elements[4].textContent =
          "Не удалось отправить данные. Попробуйте ещё раз.";
        elements[4].classList.add("error");
      }
      setTimeout(function () {
        elements[4].classList.remove("error");
        elements[4].classList.remove("success");
        elements[4].textContent = "";
      }, 1500);
    });
  } catch {}
});
