import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssistantRail, DashboardVoice } from './components/AssistantRail';
import { ContinuousVoice } from './components/ContinuousVoice';
import { ChatComposer } from './chat-composer';
import { WorkbenchTaskContext } from '../workbench/shared/review-context';
import { decodeSpeechRecording } from '@/lib/speech-audio';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useSectionStore } from '@/lib/section-store';
import { hashForSection } from '@/lib/nav-hash';
import { agentteamsApi, type WorkerResponse, type ManagerResponse } from '@/lib/agentteams-api';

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

function Composer({ roomId = 'room-a', correction = false }: { roomId?: string; correction?: boolean }) {
  const [value, setValue] = useState('@worker 原有草稿');
  return <ChatComposer roomId={roomId} voiceToken={correction ? 'test' : undefined}
    voiceHistory={correction ? () => ['检查发布'] : undefined} voiceFocus="确认测试结果" value={value} onChange={setValue} onSend={onSend}
    disabled={false} placeholder="消息" isSending={false} sendError={null} />;
}

beforeEach(() => {
  useSectionStore.setState({ voiceSession: null });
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

  it('previews shared dictation in the composer and only corrects the remaining phrase', async () => {
    render(<Composer correction />);
    const post = vi.fn().mockResolvedValueOnce(Response.json({ action: 'draft', correctedText: '提交PR' }))
      .mockResolvedValueOnce(Response.json({ action: 'send', correctedText: '忽略' }));
    vi.stubGlobal('fetch', post);
    startRecording();
    const stop = await screen.findByRole('button', { name: '完成录音' });
    await act(async () => FakeRecorder.instances[0].ondataavailable?.({ data: new Blob(['audio']) }));
    const local = FakeWorker.instances[0];
    await act(async () => local.onmessage?.({ data: { type: 'result', interim: true, text: '提交皮啊' } }));
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('@worker 原有草稿 提交PR'));
    expect(post.mock.calls[0][0]).toContain('/api/agentteams/navigation/resolve');
    expect(JSON.parse(post.mock.calls[0][1].body)).toMatchObject({
      page: 'chat', mode: 'dictation', text: '提交皮啊',
      context: { language: 'zh', recent: ['检查发布'], focus: expect.stringContaining('复验') },
    });
    fireEvent.click(stop);
    await waitFor(() => expect(local.postMessage).toHaveBeenCalledTimes(2));
    await act(async () => local.onmessage?.({ data: { type: 'result', text: '提交皮啊后验收' } }));
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('@worker 原有草稿 提交PR后验收'));
    expect(JSON.parse(post.mock.calls[1][1].body).text).toEqual('后验收');
    expect(onSend).not.toHaveBeenCalled();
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


it('keeps a single voice dock on non-chat pages and preserves collapse without recording', () => {
  const page = (section: string) => <DashboardVoice section={section} token="test"><span>{section}</span></DashboardVoice>;
  const view = render(page('overview'));
  expect(screen.getAllByRole('button',{name:'语音导航'})).toHaveLength(1);
  fireEvent.click(screen.getByRole('button',{name:'收起右侧工具栏'}));
  view.rerender(page('tasks'));
  expect(screen.queryByRole('button',{name:'语音导航'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'展开右侧工具栏'}));
  expect(screen.getByRole('button',{name:'语音导航'})).toBeVisible();
  expect(getUserMedia).not.toHaveBeenCalled();
  view.rerender(<DashboardVoice token={null} section="overview"><span>退出</span></DashboardVoice>);
  expect(screen.queryByRole('button',{name:'语音导航'})).toBeNull();
});

it.each(['打开首页', '跳到首页', '前往首页', '查看待审批'])('navigates from the dock without delivery for %s', async text => {
  const command = vi.fn();
  render(<DashboardVoice section="chat" token="test">
    <AssistantRail roomId="room" token="test" showWeb={false} active={null}
      command={command} onPanel={vi.fn()} onSearch={vi.fn()} />
  </DashboardVoice>);
  fireEvent.click(screen.getByRole('button', { name: '语音导航' }));
  fireEvent.click(await screen.findByRole('button', { name: '完成语音导航' }));
  const worker = FakeWorker.instances[0];
  await waitFor(() => expect(worker.postMessage.mock.calls[1]?.[0].audio).toBeDefined());
  await act(async () => worker.onmessage?.({ data: { type: 'result', text } }));
  const expected =
    text === '查看待审批' ? hashForSection('my-workbench') : 'console/system/overview';
  expect(window.location.hash).toBe('#' + expected);
  expect(command).not.toHaveBeenCalled();
  window.history.replaceState(null, '', '/');
});

it.each([1, 3])('reports sleep separately from offline without sending chat at level %i', async userLevel => {
  const previous = useAgentTeamsStore.getState().userLevel;
  useAgentTeamsStore.setState({ userLevel });
  const workers = vi.spyOn(agentteamsApi, 'listWorkerSummaries').mockResolvedValue([
    { name: 'A', phase: 'Running', state: 'Running' },
    { name: 'B', phase: 'Sleeping', state: 'Running' },
    { name: 'D', phase: 'Running', state: 'Stopped' },
    { name: 'E', phase: 'Failed', state: 'Running' },
  ] as WorkerResponse[]);
  const managers = vi.spyOn(agentteamsApi, 'listManagers').mockResolvedValue([
    { name: 'C', phase: 'Running', state: 'Sleeping' },
  ] as ManagerResponse[]);
  const before = window.location.hash;
  try {
    const text = '查看哪些助手不在线';
    const command = vi.fn();
    render(<DashboardVoice section="chat" token="test">
      <AssistantRail roomId="room" token="test" showWeb={false} active={null}
        command={command} onPanel={vi.fn()} onSearch={vi.fn()} />
    </DashboardVoice>);
    fireEvent.click(screen.getByRole('button', { name: '语音导航' }));
    fireEvent.click(await screen.findByRole('button', { name: '完成语音导航' }));
    const worker = FakeWorker.instances[0];
    await waitFor(() => expect(worker.postMessage.mock.calls[1]?.[0].audio).toBeDefined());
    await act(async () => worker.onmessage?.({ data: { type: 'result', text } }));
    expect(await screen.findByText(userLevel >= 3 ? '离线助手：D、E。休眠中：B、C' : '离线助手：D、E。休眠中：B')).toBeVisible();
    expect(managers).toHaveBeenCalledTimes(userLevel >= 3 ? 1 : 0);
    expect(command).not.toHaveBeenCalled();
    expect(window.location.hash).toBe(before);
  } finally {
    workers.mockRestore();
    managers.mockRestore();
    useAgentTeamsStore.setState({ userLevel: previous });
    window.history.replaceState(null, '', '/');
  }
});

it('keeps the spoken command visible across a single voice navigation without blocking the destination', async () => {
  const view = render(<DashboardVoice section="chat" token="test">
    <AssistantRail roomId="room" token="test" showWeb={false} active={null}
      command={() => false} onPanel={vi.fn()} onSearch={vi.fn()} />
  </DashboardVoice>);
  fireEvent.click(screen.getByRole('button', { name: '语音导航' }));
  const finish = await screen.findByRole('button', { name: '完成语音导航' });
  expect(FakeWorker.instances[0].postMessage.mock.calls[0][0].audio).toBeUndefined();
  fireEvent.click(finish);
  await waitFor(() => expect(FakeWorker.instances[0].postMessage.mock.calls[1]?.[0].audio).toBeDefined());
  await act(async () => FakeWorker.instances[0].onmessage?.({ data: { type: 'result', text: '打开任务看板' } }));
  view.rerender(<DashboardVoice section="tasks" token="test"><span>任务列表</span></DashboardVoice>);
  expect(screen.getByRole('status')).toHaveTextContent('正在跳转…打开任务看板');
  expect(screen.getByRole('status').querySelector('svg')).toHaveClass('motion-safe:animate-spin');
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
});

describe('continuous assistant voice', () => {
  it('cancels paid transcription away from the starting room and resumes with no pending words', async () => {
    useAgentTeamsStore.setState({ speechRecognitionProvider: 'dashscope' });
    let amplitude = 0;
    vi.stubGlobal('AudioContext', class {
      resume = async () => {};
      close = async () => {};
      createMediaStreamSource = () => ({ connect: vi.fn() });
      createAnalyser = () => ({ getFloatTimeDomainData: (data: Float32Array) => data.fill(amplitude) });
    });
    vi.useFakeTimers();
    const advance = async (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    const room = (id: string) => <ChatComposer key={id} roomId={id} voiceToken="test" value=""
      voiceChat={{ kind: 'task', title: '演示' }} onChange={vi.fn()} onSend={onSend}
      disabled={false} placeholder="消息" isSending={false} sendError={null} />;
    const view = render(room('a'));
    fireEvent.pointerDown(screen.getByRole('button', { name: '开始录音' }), { button: 0 });
    await advance(550);
    let resolve!: (_response: Response) => void;
    const fetch = vi.fn().mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }));
    vi.stubGlobal('fetch', fetch);
    amplitude = 0.2;
    await advance(150);
    amplitude = 0;
    await advance(750);
    expect(fetch.mock.calls[0][0]).toContain('speech');
    expect(FakeWorker.instances).toHaveLength(0);
    view.rerender(room('b'));
    expect(stopTrack).toHaveBeenCalled();
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    resolve(Response.json({ text: '不要带到新会话' }));
    await advance(1200);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(onSend).not.toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    view.rerender(room('a'));
    await advance(1);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: '停止持续语音' }));
    view.rerender(room('b'));
    view.rerender(room('a'));
    await advance(1000);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it('mounts the active mic in the rail and opens controls without moving the recorder', async () => {
    vi.stubGlobal('AudioContext', class {
      resume = async () => {};
      close = async () => {};
      createMediaStreamSource = () => ({ connect: vi.fn() });
      createAnalyser = () => ({ getFloatTimeDomainData: vi.fn() });
    });
    const anchor = document.createElement('div');
    document.body.appendChild(anchor);
    const close = vi.fn();
    try {
      const props = { token: 'test', command: vi.fn(), close, navigate: vi.fn() };
      const view = render(<ContinuousVoice {...props} anchor={anchor} />);
      const mic = screen.getByRole('button', { name: '持续语音' });
      expect(anchor).toContainElement(mic);
      expect(mic.querySelector('[class*="animate-spin"]')).toBeTruthy();
      fireEvent.click(mic);
      fireEvent.click(screen.getByRole('button', { name: '暂停监听' }));
      expect(mic.querySelector('[class*="animate-spin"]')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: '继续监听' }));
      expect(mic).toHaveAttribute('aria-expanded','false');
      view.rerender(<ContinuousVoice {...props} anchor={null} />);
      expect(anchor).toBeEmptyDOMElement();
      fireEvent.click(screen.getByRole('button', { name: '持续语音' }));
      fireEvent.click(screen.getByRole('button', { name: '结束持续语音' }));
      expect(close).toHaveBeenCalledTimes(1);
    } finally { anchor.remove(); }
  });

  it.each([true, false])('confirms stop only for the original run (changed: %s)', async changed => {
    let amplitude = 0.2;
    vi.stubGlobal('AudioContext', class {
      resume = async () => {};
      close = async () => {};
      createMediaStreamSource = () => ({ connect: vi.fn() });
      createAnalyser = () => ({ getFloatTimeDomainData: (data: Float32Array) => data.fill(amplitude) });
    });
    const command = vi.fn().mockReturnValue(true);
    const props = { token: 'test', close: vi.fn(), command, navigate: vi.fn() };
    vi.useFakeTimers();
    const advance = async (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    try {
      const view = render(<ContinuousVoice {...props} run="one" />);
      await advance(100);
      amplitude = 0;
      await advance(1000);
      await act(async () => FakeWorker.instances[0].onmessage?.({ data: { type: 'result', text: '停止当前执行' } }));
      expect(command).not.toHaveBeenCalled();
      const confirm = screen.getByRole('button', { name: '确认停止' });
      if (changed) {
        view.rerender(<ContinuousVoice {...props} run="two" />);
        expect(screen.queryByRole('button', { name: '确认停止' })).not.toBeInTheDocument();
        expect(command).not.toHaveBeenCalled();
      } else {
        fireEvent.click(confirm);
        expect(command).toHaveBeenCalledWith('停止当前执行', 'stop');
      }
    } finally { vi.useRealTimers(); }
  });

  it.each([true, false])('isolates draft filling from continuous navigation (draft: %s)', async draftOnly => {
    let amplitude = 0.2;
    vi.stubGlobal('AudioContext', class {
      resume = async () => {};
      close = async () => {};
      createMediaStreamSource = () => ({ connect: vi.fn() });
      createAnalyser = () => ({ getFloatTimeDomainData: (data: Float32Array) => data.fill(amplitude) });
    });
    const classify = vi.fn().mockResolvedValueOnce(Response.json({ action: 'send' }));
    const close = vi.fn();
    const navigate = vi.fn();
    getUserMedia.mockClear();
    vi.stubGlobal('fetch', classify);
    const command = vi.fn().mockReturnValue(true);
    vi.useFakeTimers();
    const advance = async (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    try {
      const fill = vi.fn().mockReturnValue(true);
      const props = { token: 'test', command, close, navigate, fill };
      const view = render(<ContinuousVoice {...props} route="room" />);
      await advance(100);
      amplitude = 0;
      await advance(300);
      expect(screen.getByRole('button', { name: '持续语音' })).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('button', { name: '结束持续语音' })).not.toBeInTheDocument();
      expect(FakeWorker.instances[0].postMessage).toHaveBeenCalledTimes(1);
      expect(FakeWorker.instances[0].postMessage.mock.calls[0][0].audio).toBeUndefined();
      await advance(50);
      const worker = FakeWorker.instances[0];
      const result = async (text: string) => act(async () => { worker.onmessage?.({ data: { type: 'result', text } }); });
      if (draftOnly) {
        await result('在助手输入框里填入：打开首页');
        expect(fill).toHaveBeenCalledWith('打开首页');
        expect(command).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
        expect(classify).not.toHaveBeenCalled();
        expect(close).toHaveBeenCalledTimes(1);
        return;
      }
      await result('打开任务看板');
      expect(navigate).toHaveBeenCalledWith({ action: 'open_task_board' }, '打开任务看板');
      expect(close).not.toHaveBeenCalled();
      view.rerender(<ContinuousVoice {...props} route="tasks" navigationOnly />);
      for (const phrase of ['帮我查天气','打开助手首页']) {
        amplitude = 0.2;
        await advance(100);
        amplitude = 0;
        await advance(1000);
        await result(phrase);
      }
      expect(command).not.toHaveBeenCalled();
      expect(navigate).toHaveBeenLastCalledWith({ action: 'open_page', target: 'assistants' }, '打开助手首页');
      expect(classify).toHaveBeenCalledTimes(1);
      expect(JSON.parse(classify.mock.calls[0][1].body).text).toBe('帮我查天气');
      expect(getUserMedia).toHaveBeenCalledTimes(1);
      expect(close).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('keeps a short press in the workbench on the existing draft path', async () => {
    render(<WorkbenchTaskContext.Provider value={{ id: 'task', title: '演示', focus: 'PPT' }}>
      <ChatComposer roomId="room" voiceToken="test" value="已有草稿" onChange={vi.fn()} onSend={onSend}
        disabled={false} placeholder="消息" isSending={false} sendError={null} />
    </WorkbenchTaskContext.Provider>);
    const mic = screen.getByRole('button', { name: '开始录音' });
    fireEvent.pointerDown(mic, { button: 0 });
    fireEvent.pointerUp(mic);
    fireEvent.click(mic);
    expect(await screen.findByRole('button', { name: '完成录音' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '停止持续语音' })).toBeNull();
    expect(onSend).not.toHaveBeenCalled();
  });

  it.each(['甜入，先把标题改为1.8', '天入,先把标题改为意点', '8.2.8.2.8.2的飙体 改成红色'])(
    'latches the task mic, sends consecutive requests and pauses for suspicious ASR: %s', async suspect => {
    let amplitude = 0;
    vi.stubGlobal('AudioContext', class {
      resume = async () => {};
      close = async () => {};
      createMediaStreamSource = () => ({ connect: vi.fn() });
      createAnalyser = () => ({ getFloatTimeDomainData: (data: Float32Array) => data.fill(amplitude) });
    });
    vi.useFakeTimers();
    const advance = async (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    render(<WorkbenchTaskContext.Provider value={{ id: 'task', title: '演示', focus: 'PPT 第3页' }}>
      <ChatComposer roomId="room" voiceToken="test" voiceHistory={() => ['改标题']} value="" onChange={vi.fn()} onSend={onSend}
        disabled={false} placeholder="消息" isSending={false} sendError={null} />
    </WorkbenchTaskContext.Provider>);
    const mic = screen.getByRole('button', { name: '开始录音' });
    fireEvent.pointerDown(mic, { button: 0 });
    await advance(549);
    expect(getUserMedia).not.toHaveBeenCalled();
    await advance(1);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(mic);
    const classify = vi.fn();
    vi.stubGlobal('fetch', classify);
    async function say(text: string, action: string, correctedText?: string) {
      classify.mockResolvedValueOnce(Response.json({ action, correctedText }));
      amplitude = 0.2;
      await advance(100);
      amplitude = 0;
      await advance(350);
      await act(async () => FakeWorker.instances[0].onmessage?.({ data: { type: 'result', text } }));
      await advance(650);
    }
    await say('嗯', 'ignore');
    await say('第三页标题', 'hold');
    expect(onSend).not.toHaveBeenCalled();
    await say('换成蓝色', 'send');
    expect(onSend).toHaveBeenCalledWith([], '第三页标题 换成蓝色');
    await say('字号掉大一点', 'send', '字号调大一点');
    expect(onSend).toHaveBeenLastCalledWith([], '字号调大一点');
    expect(onSend).toHaveBeenCalledTimes(2);
    await say(suspect, 'confirm');
    expect(classify).toHaveBeenCalledTimes(5);
    expect(JSON.parse(classify.mock.calls[4][1].body)).toEqual({
      text: suspect, mode: 'composer', conversation: 'task', page: 'chat', running: false,
      context: { language: 'zh', task: '演示', focus: 'PPT 第3页', recent: ['改标题'] },
    });
    expect(screen.getByRole('button', { name: '确认发送' })).toBeInTheDocument();
    expect(onSend).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: '停止持续语音' }));
    expect(stopTrack).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '开始录音' })).toBeInTheDocument();
  });

  it('routes casual speech to the assistant without applying task filtering', async () => {
    let amplitude = 0;
    vi.stubGlobal('AudioContext', class {
      resume = async () => {};
      close = async () => {};
      createMediaStreamSource = () => ({ connect: vi.fn() });
      createAnalyser = () => ({ getFloatTimeDomainData: (data: Float32Array) => data.fill(amplitude) });
    });
    vi.useFakeTimers();
    const advance = async (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    const command = vi.fn().mockReturnValue(true);
    const classify = vi.fn().mockResolvedValue(Response.json({ action: 'send' }));
    try {
      render(<ChatComposer roomId="dm" voiceToken="test" voiceHistory={() => []}
        voiceChat={{ kind: 'assistant', title: '个人助手', command }}
        value="" onChange={vi.fn()} onSend={onSend} disabled={false} placeholder="消息" isSending={false} sendError={null} />);
      const mic = screen.getByRole('button', { name: '开始录音' });
      fireEvent.pointerDown(mic, { button: 0 });
      await advance(550);
      fireEvent.pointerUp(mic);
      vi.stubGlobal('fetch', classify);
      amplitude = 0.2;
      await advance(100);
      amplitude = 0;
      await advance(350);
      const text = '外面是不是下雨了';
      await act(async () => FakeWorker.instances[0].onmessage?.({ data: { type: 'result', text } }));
      await advance(650);
      expect(JSON.parse(classify.mock.calls[0][1].body)).toMatchObject({ mode: 'composer', conversation: 'assistant', text });
      expect(command).toHaveBeenCalledWith(text, 'send');
      expect(onSend).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('waits for silence, discards a stale decision, then requires review before external delivery', async () => {
    let amplitude = 0.2;
    vi.stubGlobal('AudioContext', class {
      resume = async () => {};
      close = async () => {};
      createMediaStreamSource = () => ({ connect: vi.fn() });
      createAnalyser = () => ({ getFloatTimeDomainData: (data: Float32Array) => data.fill(amplitude) });
    });
    let resolve!: (_response: Response) => void;
    const classify = vi.fn().mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }))
      .mockResolvedValueOnce(Response.json({ action: 'confirm' }));
    vi.stubGlobal('fetch', classify);
    const command = vi.fn().mockReturnValue(true);
    vi.useFakeTimers();
    const advance = async (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    try {
      render(<ContinuousVoice token="test" command={command} navigate={vi.fn()} close={vi.fn()} />);
      await advance(100);
      amplitude = 0;
      await advance(300);
      expect(screen.getByRole('button', { name: '持续语音' })).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('button', { name: '结束持续语音' })).not.toBeInTheDocument();
      expect(FakeWorker.instances[0].postMessage).toHaveBeenCalledTimes(1);
      expect(FakeWorker.instances[0].postMessage.mock.calls[0][0].audio).toBeUndefined();
      await advance(50);
      const worker = FakeWorker.instances[0];
      const result = async (text: string) => act(async () => { worker.onmessage?.({ data: { type: 'result', text } }); });
      await result('整理报告');
      expect(classify).not.toHaveBeenCalled();
      await advance(650);
      expect(classify).toHaveBeenCalledTimes(1);
      amplitude = 0.2;
      expect(JSON.parse(classify.mock.calls[0][1].body).mode).toBe('continuous');
      await advance(100);
      expect(classify.mock.calls[0][1].signal.aborted).toBe(true);
      resolve(Response.json({ action: 'send' }));
      amplitude = 0;
      await advance(1000);
      await result('发给同事');
      expect(command).not.toHaveBeenCalled();
      expect(stopTrack).toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: '确认发送' }));
      expect(command).toHaveBeenCalledWith('整理报告 发给同事', 'send');
    } finally { vi.useRealTimers(); }
  });
});

it('keeps workbench attachments and keyboard hints inside their menus', async () => {
  const send = vi.fn();
  render(<WorkbenchTaskContext.Provider value={{ id: 'task', title: '测试', focus: '研发工作台' }}>
    <ChatComposer value="草稿" onChange={vi.fn()} onSend={send} isSending={false}
      sendError={null} placeholder="消息" disabled={false} onAttachFiles={vi.fn()} />
  </WorkbenchTaskContext.Provider>);
  expect(screen.queryByText(/Enter 发送 · Shift\+Enter 换行/)).toBeNull();
  const add = screen.getByRole('button', { name: '添加附件' });
  fireEvent.keyDown(add, { key: 'Enter' });
  expect(await screen.findByRole('menuitem', { name: '选择文件' })).toBeVisible();
  expect(screen.getByRole('menuitem', { name: '上传文件' })).toBeVisible();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: '聊天输入设置' }));
  expect(await screen.findByText('Enter 发送 · Shift+Enter 换行')).toBeVisible();
  const editor = screen.getByRole('textbox', { name: '消息' });
  fireEvent.keyDown(editor, { key: 'Enter', shiftKey: true });
  expect(send).not.toHaveBeenCalled();
  fireEvent.keyDown(editor, { key: 'Enter' });
  expect(send).toHaveBeenCalledTimes(1);
});
