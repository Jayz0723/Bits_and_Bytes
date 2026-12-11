// Shared by the full contact page and the small homepage embed.
// Topic links select the matching question without creating another form.
document.querySelectorAll('[data-support-topic]').forEach((link) => {
    link.addEventListener('click', () => {
        document.getElementById('topic').value = link.dataset.supportTopic;
        document.getElementById('message').focus({ preventScroll: true });
    });
});

const photoInput = document.getElementById('supportPhoto');
let photoUrl = '';
if (photoInput) {
    const preview = document.querySelector('.support-photo-preview');
    const photoStatus = document.getElementById('photoStatus');
    function clearPhoto() {
        if (photoUrl) URL.revokeObjectURL(photoUrl);
        photoUrl = '';
        preview.hidden = true;
        preview.querySelector('img').removeAttribute('src');
        photoStatus.textContent = '';
        photoInput.setCustomValidity('');
    }
    photoInput.addEventListener('change', () => {
        clearPhoto();
        const file = photoInput.files[0];
        if (!file) return;
        if (
            !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
            file.size > 5 * 1024 * 1024
        ) {
            photoInput.setCustomValidity('Choose a JPG, PNG, or WebP image no larger than 5 MB.');
            photoStatus.textContent = photoInput.validationMessage;
            return;
        }
        photoUrl = URL.createObjectURL(file);
        const image = preview.querySelector('img');
        image.onerror = () => {
            clearPhoto();
            photoInput.setCustomValidity(
                'This file cannot be opened as an image. Choose another photo.'
            );
            photoStatus.textContent = photoInput.validationMessage;
        };
        image.src = photoUrl;
        preview.querySelector('figcaption').textContent = file.name;
        preview.hidden = false;
        photoStatus.textContent =
            'Photo ready. It will be resized and sent when you submit the message.';
    });
    document.getElementById('removeSupportPhoto').addEventListener('click', () => {
        photoInput.value = '';
        clearPhoto();
    });
}

const startRequest = document.getElementById('startSupportRequest');
if (startRequest)
    startRequest.addEventListener('click', () => {
        const email = document.getElementById('addr');
        if (!email.reportValidity()) return;
        document.getElementById('email').value = email.value;
        document.getElementById('message').focus();
    });

// Every online submission is acknowledged only after the server saves it.
function supportRequestId() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = [...bytes].map((n) => n.toString(16).padStart(2, '0')).join('');
    return [
        hex.slice(0, 8),
        hex.slice(8, 12),
        hex.slice(12, 16),
        hex.slice(16, 20),
        hex.slice(20),
    ].join('-');
}

async function supportPhotoData() {
    const file = photoInput?.files[0];
    if (!file) return '';
    if (
        !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
        file.size > 5 * 1024 * 1024
    )
        throw new Error('Choose a JPG, PNG or WebP image up to 5 MB.');
    const image = new Image();
    const url = URL.createObjectURL(file);
    try {
        image.src = url;
        await image.decode();
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        for (const quality of [0.85, 0.65, 0.45, 0.25]) {
            const data = canvas.toDataURL('image/jpeg', quality);
            if (data.length <= 80023) return data;
        }
        throw new Error('This photo is too detailed. Choose a smaller image.');
    } finally {
        URL.revokeObjectURL(url);
    }
}

document.querySelectorAll('[data-support-form]').forEach((form) => {
    let busy = false,
        previousPayload = '',
        requestId = '';
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (busy || !form.reportValidity()) return;
        const status = form.querySelector('.support-form-status');
        if (!/^https?:$/.test(location.protocol)) {
            status.textContent = 'Open the website through the store server to send this message.';
            return;
        }
        busy = true;
        const button = form.querySelector('[type="submit"]');
        button.disabled = true;
        status.textContent = 'Sending your message…';
        form.querySelector('.support-draft').hidden = true;
        try {
            const values = new FormData(form);
            const body = {
                name: values.get('name').trim(),
                email: values.get('email').trim(),
                topic: values.get('topic'),
                message: values.get('message').trim(),
                photo: await supportPhotoData(),
            };
            const payload = JSON.stringify(body);
            if (payload !== previousPayload) {
                requestId = supportRequestId();
                previousPayload = payload;
            }
            const response = await fetch('/api/support', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...body, requestId }),
                signal: AbortSignal.timeout(20000),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'The message could not be saved.');
            const draft = form.querySelector('.support-draft');
            draft.querySelector('h3').textContent = 'Message received';
            draft.querySelector('p').textContent =
                'Reference: ' + result.message.id + '\nTopic: ' + body.topic + '\n' + body.message;
            draft.hidden = false;
            status.textContent =
                'Your message is saved for the store team. Reference: ' +
                result.message.id +
                '. This confirmation is not an email notification.';
            document.getElementById('removeSupportPhoto')?.click();
            form.reset();
            previousPayload = '';
            requestId = '';
        } catch (error) {
            status.textContent =
                (error.name === 'TimeoutError'
                    ? 'The connection timed out. Retry to check whether your message was saved.'
                    : error.message || 'Cannot reach the store server.') +
                ' Your form has been kept so you can retry.';
        } finally {
            busy = false;
            button.disabled = false;
        }
    });
});

const supportFrame = document.querySelector('.home-support iframe');
if (supportFrame) {
    window.addEventListener('message', (event) => {
        // Only our own iframe can request a layout resize; no personal data is passed.
        if (
            event.source !== supportFrame.contentWindow ||
            event.data?.type !== 'support-widget-height'
        )
            return;
        const height = Number(event.data.height);
        if (Number.isFinite(height))
            supportFrame.style.height = Math.max(500, Math.min(1800, height)) + 'px';
    });
}
if (document.body.classList.contains('support-widget-page') && window.parent !== window) {
    new ResizeObserver(() => {
        window.parent.postMessage(
            {
                type: 'support-widget-height',
                height:
                    Math.ceil(document.querySelector('main').getBoundingClientRect().height) + 4,
            },
            '*'
        );
    }).observe(document.querySelector('main'));
}
