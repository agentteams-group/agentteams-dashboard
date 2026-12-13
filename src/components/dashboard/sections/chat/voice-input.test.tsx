import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatComposer } from './chat-composer';
import { decodeSpeechRecording } from '@/lib/speech-audio';
import { useAgentTeamsStore } from '@/lib/agentteams-store';

vi.mock('@/lib/speech-audio', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/speech-audio')>(),
  decodeSpeechRecording: vi.fn().mockResolvedValue(new Float32Array([0.1, 0.2])),
}));

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((_event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() { FakeWorker.instances.push(this); }
}
class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static isTypeSupported = () => true;
  state = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((_event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { FakeRecorder.instances.push(this); }
  start() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['audio'], { type: this.mimeType }) });
    queueMicrotask(() => this.onstop?.());
  }
}

const stopTrack = vi.fn();
const getUserMedia = vi.fn();
const onSend = vi.fn();
const originalMedia = navigator.mediaDevices;

function Composer({ roomId = 'room-a' }: { roomId?: string }) {
  const [value, setValue] = useState('@worker 原有草稿');
  return <ChatComposer roomId={roomId} value={value} onChange={setValue} onSend={onSend}
    disabled={false} placeholder="消息" isSending={false} sendError={null} />;
}

beforeEach(() => {
  useAgentTeamsStore.setState({ speechRecognitionProvider: 'local', speechRecognitionLanguage: 'zh' });
  FakeWorker.instances = [];
  FakeRecorder.instances = [];
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ dashscopeAvailable: false })));
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  getUserMedia.mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: originalMedia });
});

function startRecording() {
  const button = screen.getByRole('button', { name: '开始录音' });
  fireEvent.click(button);
  return button;
}

async function recordAndFinish() {
  const previousRequests = FakeWorker.instances[0]?.postMessage.mock.calls.length ?? 0;
  const startButton = startRecording();
  const stopButton = await screen.findByRole('button', { name: '完成录音' });
  expect(stopButton).toBe(startButton);
  fireEvent.click(stopButton);
  await waitFor(() => expect(FakeWorker.instances[0]?.postMessage).toHaveBeenCalledTimes(previousRequests + 1));
}

describe('voice input in the composer', () => {
  it('opens shared chat and voice settings from the down arrow immediately left of the microphone', () => {
    render(<Composer />);
    const trigger = screen.getByRole('button', { name: '聊天输入设置' });
    expect(trigger.nextElementSibling).toBe(screen.getByRole('button', { name: '开始录音' }));
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog', { name: '聊天输入设置面板' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '回复中按 Enter' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '语音识别方式' })).toHaveValue('local');
    fireEvent.change(screen.getByRole('combobox', { name: '识别语言' }), { target: { value: 'en' } });
    fireEvent.click(trigger);
    fireEvent.click(trigger);
    expect(screen.getByRole('combobox', { name: '识别语言' })).toHaveValue('en');
    expect(screen.getByRole('textbox')).toHaveValue('@worker 原有草稿');
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('keeps speech recognition preferences when switching conversations', async () => {
    const open = () => fireEvent.click(screen.getByRole('button', { name: '聊天输入设置' }));
    vi.mocked(fetch).mockImplementation(async () => Response.json({ dashscopeAvailable: true }));
    const view = render(<Composer key="assistant" roomId="assistant" />);
    open();
    await waitFor(() => expect(screen.getByRole('option', { name: '百炼（按量付费）' })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText('语音识别方式'), { target: { value: 'dashscope' } });
    fireEvent.change(screen.getByLabelText('识别语言'), { target: { value: 'en' } });
    view.rerender(<Composer key="task" roomId="task" />);
    open();
    expect(screen.getByLabelText('语音识别方式')).toHaveValue('dashscope');
    expect(screen.getByLabelText('识别语言')).toHaveValue('en');
  });

  it('loads no model initially, appends successive recordings to the draft and sends only on user action', async () => {
    render(<Composer />);
    expect(FakeWorker.instances).toHaveLength(0);
    expect(screen.queryByRole('button', { name: '语音设置' })).not.toBeInTheDocument();
    await recordAndFinish();
    expect(screen.queryByRole('dialog', { name: '聊天输入设置面板' })).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(FakeWorker.instances[0].postMessage.mock.calls[0][0]).toMatchObject({ language: 'zh' });
    expect(stopTrack).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '发送消息' })).toBeDisabled();
    await act(async () => FakeWorker.instances[0].onmessage?.({ data: { type: 'result', text: '檢查 Nacos 配置。' } }));
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('@worker 原有草稿 检查 Nacos 配置。'));

    await recordAndFinish();
    await act(async () => FakeWorker.instances[0].onmessage?.({ data: { type: 'result', text: '再看一下日誌。' } }));
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('@worker 原有草稿 检查 Nacos 配置。 再看一下日志。'));
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '修改后的文字' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('cancels recognition and ignores late results after switching rooms', async () => {
    const { rerender } = render(<Composer />);
    await recordAndFinish();
    const worker = FakeWorker.instances[0];
    rerender(<Composer roomId="room-b" />);
    expect(worker.terminate).toHaveBeenCalled();
    await act(async () => worker.onmessage?.({ data: { type: 'result', text: '旧房间结果' } }));
    expect(screen.getByRole('textbox')).toHaveValue('@worker 原有草稿');
    expect(onSend).not.toHaveBeenCalled();
  });

  it('cancels a pending permission request and releases a late microphone stream', async () => {
    let resolve!: (_value: unknown) => void;
    getUserMedia.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    render(<Composer />);
    startRecording();
    fireEvent.click(await screen.findByRole('button', { name: '取消语音输入' }));
    await act(async () => resolve({ getTracks: () => [{ stop: stopTrack }] }));
    expect(stopTrack).toHaveBeenCalled();
    expect(FakeRecorder.instances).toHaveLength(0);
    expect(screen.getByRole('textbox')).toHaveValue('@worker 原有草稿');
  });

  it('keeps the draft on permission and recognition failures', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    render(<Composer />);
    startRecording();
    expect(await screen.findByRole('alert')).toHaveTextContent('麦克风');
    await recordAndFinish();
    await act(async () => FakeWorker.instances[0].onmessage?.({ data: { type: 'error', error: '识别失败' } }));
    expect(screen.getByRole('alert')).toHaveTextContent('识别失败');
    expect(screen.getByRole('textbox')).toHaveValue('@worker 原有草稿');
  });

  it.each(['local', 'dashscope'] as const)('shows microphone amplitude without recording copy for %s', async provider => {
    vi.useFakeTimers();
    useAgentTeamsStore.setState({ speechRecognitionProvider: provider });
    let volume = 0;
    const close = vi.fn();
    vi.stubGlobal('AudioContext', class {
      createMediaStreamSource = () => ({ connect: vi.fn() });
      createAnalyser = () => ({
        getFloatTimeDomainData: (samples: Float32Array) => samples.fill(volume),
      });
      close = close;
    });
    const view = render(<Composer />);
    expect(screen.getByRole('button', { name: '开始录音' })).toHaveAttribute('title', '开始录音');
    startRecording();
    await act(async () => {});
    const wave = screen.getByRole('img', { name: '录音波形' });
    expect(view.container).not.toHaveTextContent(/录音中|本地免费|百炼付费|\d+s/);
    const silence = wave.innerHTML;
    volume = 0.1;
    act(() => vi.advanceTimersByTime(150));
    expect(wave.innerHTML).not.toBe(silence);
    volume = 0;
    act(() => vi.advanceTimersByTime(3000));
    expect(wave.innerHTML).toBe(silence);
    fireEvent.click(screen.getByRole('button', { name: '取消语音输入' }));
    expect(wave).not.toBeInTheDocument();
    expect(close).toHaveBeenCalledOnce();
    expect(onSend).not.toHaveBeenCalled();
  });

  it.each(['', '@worker 原有草稿'])('stops and sends the transcript once with draft "%s"', async draft => {
    render(<Composer />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: draft } });
    startRecording();
    await screen.findByRole('button', { name: '完成录音' });
    const send = screen.getByRole('button', { name: '发送消息' });
    expect(send).toBeEnabled();
    fireEvent.click(send);
    expect(FakeRecorder.instances[0].state).toBe('inactive');
    expect(send).toBeDisabled();
    fireEvent.click(send);
    await waitFor(() => expect(FakeWorker.instances[0]?.postMessage).toHaveBeenCalledOnce());
    expect(onSend).not.toHaveBeenCalled();
    await act(async () => FakeWorker.instances[0].onmessage?.({ data: { type: 'result', text: '檢查日誌。' } }));
    await waitFor(() => expect(onSend).toHaveBeenCalledOnce());
    expect(onSend).toHaveBeenCalledWith([], [draft, '检查日志。'].filter(Boolean).join(' '));
  });

  it('discards a pending voice send on cancellation or room change', async () => {
    const view = render(<Composer />);
    for (const action of ['cancel', 'switch']) {
      startRecording();
      await screen.findByRole('button', { name: '完成录音' });
      fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
      await waitFor(() => expect(FakeWorker.instances.at(-1)?.postMessage).toHaveBeenCalledOnce());
      const worker = FakeWorker.instances.at(-1)!;
      if (action === 'cancel') fireEvent.click(screen.getByRole('button', { name: '取消语音输入' }));
      else view.rerender(<Composer roomId="room-b" />);
      await act(async () => worker.onmessage?.({ data: { type: 'result', text: '过期结果' } }));
      expect(onSend).not.toHaveBeenCalled();
      expect(screen.getByRole('textbox')).toHaveValue('@worker 原有草稿');
    }
  });

  it('does not send the existing draft when a requested voice send has no speech', async () => {
    useAgentTeamsStore.setState({ speechRecognitionProvider: 'dashscope' });
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ text: '  ' }));
    render(<Composer />);
    startRecording();
    await screen.findByRole('button', { name: '完成录音' });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('未识别到语音');
    expect(screen.getByRole('textbox')).toHaveValue('@worker 原有草稿');
    expect(onSend).not.toHaveBeenCalled();
  });

  it('stops an active microphone when cancelled without starting recognition', async () => {
    render(<Composer />);
    startRecording();
    await screen.findByRole('button', { name: '完成录音' });
    fireEvent.click(screen.getByRole('button', { name: '取消语音输入' }));
    expect(stopTrack).toHaveBeenCalled();
    expect(FakeRecorder.instances[0].state).toBe('inactive');
    expect(FakeWorker.instances).toHaveLength(0);
    expect(screen.getByRole('textbox')).toHaveValue('@worker 原有草稿');
  });

  it('finishes recording at 60 seconds', async () => {
    vi.useFakeTimers();
    render(<Composer />);
    startRecording();
    await act(async () => {});
    expect(FakeRecorder.instances[0].state).toBe('recording');
    await act(async () => { vi.advanceTimersByTime(60000); });
    expect(FakeRecorder.instances[0].state).toBe('inactive');
    expect(stopTrack).toHaveBeenCalled();
    expect(FakeWorker.instances[0].postMessage).toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
  });

  it('explains HTTPS before asking for the microphone', async () => {
    vi.stubGlobal('isSecureContext', false);
    render(<Composer />);
    startRecording();
    expect(await screen.findByRole('alert')).toHaveTextContent('HTTPS');
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('uses the paid service only after explicit selection, without starting a local worker', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ dashscopeAvailable: true }))
      .mockResolvedValueOnce(Response.json({ text: '百煉轉寫' }));
    render(<Composer />);
    fireEvent.click(screen.getByRole('button', { name: '聊天输入设置' }));
    await waitFor(() => expect(screen.getByRole('option', { name: '百炼（按量付费）' })).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText('语音识别方式'), { target: { value: 'dashscope' } });
    startRecording();
    const stopButton = await screen.findByRole('button', { name: '完成录音' });
    expect(screen.queryByRole('dialog', { name: '聊天输入设置面板' })).not.toBeInTheDocument();
    fireEvent.click(stopButton);
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('@worker 原有草稿 百炼转写'));
    expect(FakeWorker.instances).toHaveLength(0);
    expect(vi.mocked(fetch).mock.calls[1][1]).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'audio/wav' } });
    expect(onSend).not.toHaveBeenCalled();
    expect(decodeSpeechRecording).toHaveBeenCalled();
  });
});
