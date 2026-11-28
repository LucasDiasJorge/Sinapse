"""Fala um texto com uma voz neural do Piper, no computador, sem serviço na internet.

Uso: python tts.py <modelo.onnx> [velocidade] [saida.wav]. O texto vem pelo stdin, em UTF-8. Sem saida.wav, toca o
áudio (winsound, da biblioteca padrão do Python) e só termina quando ele acaba. Chamado pelo host (host/tts.js) com o
Python do ambiente próprio da Sinapse, onde o install do host pôs o pacote piper-tts.

python tts.py --serve: fica aberto para o player de leitura (host/tts.js, ttsSynth). Cada linha do stdin é um pedido
JSON {"id", "model", "text", "speed"}; cada linha do stdout, a resposta {"id", "wav"} (o WAV em base64) ou
{"id", "error"}. As vozes ficam carregadas entre um pedido e outro. Termina quando o stdin fecha.
"""
import base64
import io
import json
import sys
import wave

from piper import PiperVoice, SynthesisConfig


def synthesize(voice, text, speed):
    buffer = io.BytesIO()
    with wave.open(buffer, 'wb') as wav:
        # length_scale é a duração: mais rápido, menor.
        voice.synthesize_wav(text, wav, syn_config=SynthesisConfig(length_scale=1 / max(0.5, min(2.0, speed))))
    return buffer.getvalue()


def serve():
    voices = {}
    stdin = io.TextIOWrapper(sys.stdin.buffer, encoding='utf-8')
    for line in stdin:
        if not line.strip():
            continue
        request_id = None
        try:
            request = json.loads(line)
            request_id = request.get('id')
            model = request['model']
            if model not in voices:
                voices[model] = PiperVoice.load(model)
            audio = synthesize(voices[model], str(request.get('text', '')).strip(), float(request.get('speed') or 1))
            reply = {'id': request_id, 'wav': base64.b64encode(audio).decode('ascii')}
        except Exception as error:  # noqa: BLE001 - a resposta leva o motivo; o processo continua para os próximos.
            reply = {'id': request_id, 'error': str(error) or type(error).__name__}
        sys.stdout.write(json.dumps(reply) + '\n')
        sys.stdout.flush()


def main():
    if len(sys.argv) > 1 and sys.argv[1] == '--serve':
        serve()
        return
    model = sys.argv[1]
    speed = float(sys.argv[2]) if len(sys.argv) > 2 else 1.0
    output = sys.argv[3] if len(sys.argv) > 3 else ''
    text = sys.stdin.buffer.read().decode('utf-8').strip()
    if not text:
        return
    audio = synthesize(PiperVoice.load(model), text, speed)
    if output:
        with open(output, 'wb') as file:
            file.write(audio)
    else:
        import winsound

        winsound.PlaySound(audio, winsound.SND_MEMORY)


if __name__ == '__main__':
    main()
