// Web3Forms forwards each message to the site owner's address, which only Web3Forms knows.
// The key can be public: it can only send messages to that address.
const WEB3FORMS_KEY = '58916101-8602-41b6-8a13-9d862aadf9ee';
const WEB3FORMS_URL = 'https://api.web3forms.com/submit';

export function setUpFeedback(dialog, openButton) {
    const form = dialog.querySelector('form');
    const status = dialog.querySelector('#feedback-status');
    const send = dialog.querySelector('#feedback-send');

    openButton.addEventListener('click', () => {
        status.textContent = '';
        status.classList.remove('is-error');
        dialog.showModal();
    });
    dialog.querySelector('[data-feedback-close]').addEventListener('click', () => dialog.close());

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const fields = new FormData(form);
        send.disabled = true;
        status.classList.remove('is-error');
        status.textContent = 'Sending…';
        try {
            const response = await fetch(WEB3FORMS_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({
                    access_key: WEB3FORMS_KEY,
                    subject: 'TfwNoSub feedback',
                    from_name: 'TfwNoSub',
                    message: fields.get('message'),
                    // Web3Forms makes this the reply-to address.
                    email: fields.get('email'),
                    page: location.href,
                    botcheck: fields.get('botcheck') !== null,
                }),
            });
            const result = await response.json();
            if (!result.success) {
                throw new Error(result.message);
            }
            form.reset();
            status.textContent = 'Thanks, your message was sent.';
        } catch {
            status.classList.add('is-error');
            status.textContent = "Couldn't send it. Please try again later.";
        } finally {
            send.disabled = false;
        }
    });
}
