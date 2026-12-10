import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  Loader2,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import { apiRequest, SAMPLE_TRANSCRIPTS } from '../lib/api';
import type { AiEngineStatus, Meeting } from '../types';

interface NewMeetingPageProps {
  aiEngines: AiEngineStatus;
  onAnalysisComplete: (meeting: Meeting) => void;
}

const MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024;

export const NewMeetingPage: React.FC<NewMeetingPageProps> = ({
  aiEngines,
  onAnalysisComplete,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [title, setTitle] = useState('');
  const [meetingDate, setMeetingDate] = useState(new Date().toISOString().slice(0, 10));
  const [participants, setParticipants] = useState('');
  const [description, setDescription] = useState('');
  const [transcript, setTranscript] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preferredEngine, setPreferredEngine] = useState<'auto' | 'gemini' | 'groq'>('auto');

  const [dragOver, setDragOver] = useState(false);
  const [progressStage, setProgressStage] = useState<
    'idle' | 'uploading' | 'analyzing' | 'validating'
  >('idle');
  const [uploadPercent, setUploadPercent] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const validateAndAttachFile = (file: File) => {
    setError(null);
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.txt') && !lowerName.endsWith('.vtt')) {
      setError('Invalid file type. Only .txt and .vtt transcript files are supported.');
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setError('File exceeds the 2 MB limit. Please upload a smaller transcript.');
      return;
    }
    setSelectedFile(file);

    // Read file preview into transcript area for user clarity
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setTranscript(reader.result);
        if (!title.trim()) {
          const base = file.name.replace(/\.(txt|vtt)$/i, '').replace(/[_-]+/g, ' ');
          setTitle(base);
        }
      }
    };
    reader.onerror = () => {
      setError('Could not read the selected file from disk. Please try selecting it again or paste the transcript text.');
    };
    reader.readAsText(file);
  };

  const handleLoadSample = (sampleId: string) => {
    const sample = SAMPLE_TRANSCRIPTS.find((s) => s.id === sampleId);
    if (!sample) return;
    setError(null);
    setSelectedFile(null);
    setTitle(sample.title);
    setMeetingDate(sample.meeting_date);
    setParticipants(sample.participants);
    setDescription(sample.description);
    setTranscript(sample.transcript);
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError('Please enter a meeting title.');
      return;
    }
    if (!selectedFile && transcript.trim().length < 20) {
      setError('Please paste a meeting transcript (at least 20 characters) or upload a .txt / .vtt file.');
      return;
    }

    try {
      setProgressStage('uploading');
      setUploadPercent(25);

      let uploadedMeeting: Meeting;
      let effectiveTranscript = transcript.trim();
      const detectedSourceType: 'paste' | 'txt' | 'vtt' = selectedFile
        ? selectedFile.name.toLowerCase().endsWith('.vtt')
          ? 'vtt'
          : 'txt'
        : 'paste';

      if (selectedFile && effectiveTranscript.length < 20) {
        try {
          effectiveTranscript = (await selectedFile.text()).trim();
        } catch {
          // Fall back to multipart FormData below if browser blocks direct .text()
        }
      }

      if (effectiveTranscript.length >= 20) {
        const uploadRes = await apiRequest<{ meeting: Meeting }>('/api/meetings/upload', {
          method: 'POST',
          body: JSON.stringify({
            title: title.trim(),
            meeting_date: meetingDate,
            participants: participants.trim(),
            description: description.trim(),
            transcript: effectiveTranscript,
            source_type: detectedSourceType,
          }),
        });
        uploadedMeeting = uploadRes.meeting;
      } else if (selectedFile) {
        const formData = new FormData();
        formData.append('file', selectedFile);
        formData.append('title', title.trim());
        formData.append('meeting_date', meetingDate);
        formData.append('participants', participants.trim());
        formData.append('description', description.trim());

        const uploadData = await apiRequest<{ meeting: Meeting }>('/api/meetings/upload', {
          method: 'POST',
          body: formData,
        });
        uploadedMeeting = uploadData.meeting;
      } else {
        throw new Error('Please provide a meeting transcript (at least 20 characters).');
      }

      setUploadPercent(60);
      setProgressStage('analyzing');

      const analyzedRes = await apiRequest<{ meeting: Meeting }>('/api/ai/analyze', {
        method: 'POST',
        body: JSON.stringify({
          meeting_id: uploadedMeeting.id,
          engine: preferredEngine,
        }),
      });

      setUploadPercent(100);
      setProgressStage('validating');
      onAnalysisComplete(analyzedRes.meeting);
    } catch (err) {
      setProgressStage('idle');
      setUploadPercent(0);
      setError(err instanceof Error ? err.message : 'Failed to analyze meeting transcript.');
    }
  };

  const isBusy = progressStage !== 'idle';

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Analyze a New Meeting
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Upload a .txt or .vtt transcript file or paste notes directly to extract structured summaries, decisions, and action items.
          </p>
        </div>
      </div>

      {/* Quick Sample Transcripts Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-medium text-slate-600">
            Load a sample transcript for quick testing:
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {SAMPLE_TRANSCRIPTS.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={isBusy}
                onClick={() => handleLoadSample(s.id)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-700 transition-colors"
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Progress Banner */}
      {isBusy && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-5">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-2.5">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
              <span className="text-sm font-semibold text-indigo-900">
                {progressStage === 'uploading' && 'Uploading and parsing transcript...'}
                {progressStage === 'analyzing' && 'Running AI Meeting Intelligence Engine...'}
                {progressStage === 'validating' && 'Validating structured JSON output...'}
              </span>
            </div>
            <span className="text-xs font-mono font-medium text-indigo-700 tabular-nums">
              {uploadPercent}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-indigo-100 overflow-hidden">
            <div
              className="h-full bg-indigo-600 transition-all duration-300"
              style={{ width: `${uploadPercent}%` }}
            />
          </div>
        </div>
      )}

      <form onSubmit={handleAnalyze} className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
        {/* Metadata Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Meeting Title *
            </label>
            <input
              type="text"
              required
              disabled={isBusy}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Q4 Architecture & API Sync"
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Meeting Date *
            </label>
            <input
              type="date"
              required
              disabled={isBusy}
              value={meetingDate}
              onChange={(e) => setMeetingDate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 tabular-nums focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Participant Names
            </label>
            <input
              type="text"
              disabled={isBusy}
              value={participants}
              onChange={(e) => setParticipants(e.target.value)}
              placeholder="Comma-separated (e.g., Rahul, Priya, Ananya)"
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              AI Extraction Engine
            </label>
            <select
              disabled={isBusy}
              value={preferredEngine}
              onChange={(e) => setPreferredEngine(e.target.value as 'auto' | 'gemini' | 'groq')}
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="auto">
                Auto ({aiEngines.groq_configured ? 'Groq Cloud AI' : 'Gemini 4 Hydrogen'})
              </option>
              <option value="gemini" disabled={!aiEngines.gemini_configured}>
                Gemini 4 Hydrogen {aiEngines.gemini_configured ? '' : '(Not Configured)'}
              </option>
              <option value="groq" disabled={!aiEngines.groq_configured}>
                Groq Cloud AI {aiEngines.groq_configured ? '' : '(GROQ_API_KEY not set)'}
              </option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Meeting Description (Optional)
          </label>
          <input
            type="text"
            disabled={isBusy}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Brief context or agenda for this meeting"
            className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        {/* File Dropzone */}
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Upload Transcript File (.txt or .vtt, max 2 MB)
          </label>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) validateAndAttachFile(file);
            }}
            className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
              dragOver
                ? 'border-indigo-500 bg-indigo-50/50'
                : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.vtt,text/plain,text/vtt"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) validateAndAttachFile(file);
              }}
            />

            {selectedFile ? (
              <div className="flex items-center justify-center gap-3">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                <div className="text-left">
                  <p className="text-sm font-medium text-slate-900">{selectedFile.name}</p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {(selectedFile.size / 1024).toFixed(1)} KB
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setSelectedFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="ml-2 rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                  aria-label="Remove file"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center">
                <UploadCloud className="h-7 w-7 text-slate-400" />
                <p className="mt-2 text-sm text-slate-600">
                  Drag and drop a transcript file here, or{' '}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="font-semibold text-indigo-600 hover:text-indigo-700"
                  >
                    browse files
                  </button>
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Supports Zoom/Teams/Google Meet .vtt captions and plain .txt logs
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Paste Transcript */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-sm font-medium text-slate-700">
              Meeting Transcript Content *
            </label>
            <span className="text-xs text-slate-400 tabular-nums">
              {transcript.length} characters
            </span>
          </div>
          <textarea
            rows={9}
            disabled={isBusy}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Paste your meeting transcript here (e.g., Speaker: Discussion notes...)"
            className="w-full rounded-lg border border-slate-200 bg-white p-3.5 font-mono text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <FileText className="h-4 w-4 text-slate-400" />
            <span>Output opens in Human-in-the-Loop Review before any emails or invites are sent.</span>
          </div>

          <button
            type="submit"
            disabled={isBusy}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-4 w-4" />
            <span>{isBusy ? 'Analyzing...' : 'Analyze Meeting with AI'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
