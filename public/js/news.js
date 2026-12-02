document.addEventListener("DOMContentLoaded", () => {
  try {
    const forms = document.querySelectorAll(".card-form");

    forms.forEach((form) => {
      form.addEventListener("submit", async (event) => {
        // 1. Отменяем стандартную перезагрузку страницы
        event.preventDefault();

        const submitBtn = form.querySelector('[type="submit"]');
        const statusBox = form.querySelector(".form-status");
        const originalBtnText = submitBtn.value || submitBtn.textContent;

        // 2. Собираем все поля формы в объект { name: value }
        const formData = new FormData(form);
        const data = Object.fromEntries(formData.entries());

        // 3. Блокируем кнопку на время отправки
        submitBtn.disabled = true;
        submitBtn.value = "Отправка...";
        if (statusBox) {
          statusBox.textContent = "";
          statusBox.className = "form-status";
        }

        try {
          // 4. Отправляем запрос на адрес из атрибута action (/game/set или /news/create)
          const response = await fetch(form.action, {
            method: form.method || "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify(data),
          });

          if (!response.ok) {
            throw new Error(`Ошибка сервера: ${response.status}`);
          }

          // 5. Успешная отправка
          form.reset();
          if (statusBox) {
            statusBox.textContent = "Успешно сохранено!";
            statusBox.classList.add("success");
          }
        } catch (error) {
          // 6. Обработка ошибки
          console.error("Ошибка отправки:", error);
          if (statusBox) {
            statusBox.textContent =
              "Не удалось отправить данные. Попробуйте ещё раз.";
            statusBox.classList.add("error");
          }
        } finally {
          // 7. Возвращаем кнопку в исходное состояние
          submitBtn.disabled = false;
          submitBtn.value = originalBtnText;
        }
      });
    });
  } catch {}
});
