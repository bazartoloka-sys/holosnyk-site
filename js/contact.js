// Форма звернення: help.html і гіди. Надсилає на /api/contact (worker.js).
(function () {
  var form = document.getElementById('contactForm');
  if (!form) return;
  var status = form.querySelector('.contact-form__status');
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var fd = new FormData(form);
    var payload = {
      name: fd.get('name'),
      contact: fd.get('contact'),
      message: fd.get('message'),
      website: fd.get('website'),
    };
    var btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    status.textContent = 'Надсилаємо…';
    fetch('/api/contact', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(function (res) {
        return res.json().then(function (data) {
          return { ok: res.ok && data.ok };
        });
      })
      .then(function (result) {
        if (result.ok) {
          form.reset();
          status.textContent = 'Дякуємо, повідомлення надіслано. Відповімо особисто.';
        } else {
          status.textContent = 'Не вдалося надіслати. Спробуйте ще раз або напишіть у Спільноти.';
        }
      })
      .catch(function () {
        status.textContent = 'Не вдалося надіслати. Спробуйте ще раз або напишіть у Спільноти.';
      })
      .finally(function () {
        btn.disabled = false;
      });
  });
})();
