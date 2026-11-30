import React, { useState, useEffect, useRef, useMemo, Component } from 'react';
import {
  Mic,
  MicOff,
  Sparkles,
  CheckCircle2,
  Clock,
  AlertTriangle,
  IndianRupee,
  Calendar,
  User,
  Briefcase,
  Bell,
  BellRing,
  Edit3,
  Trash2,
  Check,
  X,
  Search,
  Plus,
  Copy,
  RotateCcw,
  FileText,
  ShieldCheck,
} from 'lucide-react';

// ============================================================================
// CONSTANTS & UTILITIES
// ============================================================================

const STORAGE_KEY = 'nova_commitments_v1';

/**
 * Formats a Date object into YYYY-MM-DD in local time.
 */
function toLocalISODate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns a YYYY-MM-DD date string offset by `days` from today.
 */
function getRelativeDate(days) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return toLocalISODate(d);
}

/**
 * Formats a numeric amount cleanly with Indian locale commas.
 */
function formatCurrency(amount) {
  const num = Number(amount);
  if (Number.isNaN(num)) return '₹0';
  return `₹${num.toLocaleString('en-IN')}`;
}

/**
 * Computes day difference between a YYYY-MM-DD deadline and today.
 * Negative = overdue, 0 = today, positive = upcoming.
 */
function getDaysUntil(dateStr) {
  if (!dateStr) return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const target = new Date(parts[0], parts[1] - 1, parts[2]);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

/**
 * Formats a YYYY-MM-DD string into a human-readable date like "05 Dec 2026".
 */
function formatReadableDate(dateStr) {
  if (!dateStr) return 'No deadline';
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Generates initial demo records only on the very first launch when no
 * localStorage entry exists yet.
 */
function createInitialSampleData() {
  return [
    {
      id: 'nova-sample-1',
      customerName: 'Ramesh Kumar',
      workDetails: 'Split AC servicing and gas refill',
      amount: 2400,
      deadline: getRelativeDate(-1), // Overdue by 1 day
      paymentStatus: 'pending',
      workStatus: 'in_progress',
      reminderEnabled: true,
      notes: 'Customer requested evening visit after 5 PM.',
      createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
    },
    {
      id: 'nova-sample-2',
      customerName: 'Priya Sharma',
      workDetails: 'Boutique website landing page redesign',
      amount: 15000,
      deadline: getRelativeDate(0), // Due today
      paymentStatus: 'pending',
      workStatus: 'in_progress',
      reminderEnabled: true,
      notes: '50% advance pending confirmation.',
      createdAt: new Date(Date.now() - 86400000).toISOString(),
    },
    {
      id: 'nova-sample-3',
      customerName: 'Anita Nair',
      workDetails: 'Brand logo and visiting card print layout',
      amount: 4500,
      deadline: getRelativeDate(3),
      paymentStatus: 'paid',
      workStatus: 'completed',
      reminderEnabled: false,
      notes: 'Paid via UPI.',
      createdAt: new Date(Date.now() - 86400000 * 3).toISOString(),
    },
  ];
}

// ============================================================================
// CLIENT-SIDE EXTRACTION ENGINE (NO API KEY REQUIRED)
// ============================================================================

const MONTH_MAP = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const WEEKDAY_MAP = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

const NON_NAME_WORDS = new Set([
  'today', 'tomorrow', 'yesterday', 'next', 'this', 'monday', 'tuesday',
  'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'pending',
  'paid', 'unpaid', 'due', 'rupees', 'rs', 'inr', 'usd', 'amount', 'work',
  'task', 'job', 'project', 'repair', 'service', 'design', 'delivery',
  'website', 'logo', 'payment', 'reminder', 'need', 'needs', 'wants',
  'by', 'on', 'for', 'from', 'client', 'customer', 'the', 'a', 'an',
]);

/**
 * Extracts customer name, work details, amount, deadline, and payment status
 * from natural spoken or typed text completely offline.
 */
function parseCommitmentText(rawInput) {
  const original = (rawInput || '').trim();
  let working = original;

  // 1. Extract Payment Status cues
  let paymentStatus = 'pending';
  if (/\b(already paid|paid|received|settled)\b/i.test(working)) {
    paymentStatus = 'paid';
  } else if (/\b(unpaid|pending|not paid|to pay|due)\b/i.test(working)) {
    paymentStatus = 'pending';
  }

  // 2. Extract Amount (supports ₹, Rs., INR, $, "5000 rupees", "4.5k", "12,500")
  let amount = '';
  const amountPatterns = [
    /(?:₹|rs\.?|inr|\$)\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*(k)?\b/i,
    /\b(\d+(?:,\d+)*(?:\.\d+)?)\s*(k)?\s*(?:rupees|rs\.?|inr|bucks|dollars)\b/i,
    /\b(\d+(?:\.\d+)?)(k)\b/i,
    /(?:amount|price|cost|charge|fee|worth|for)\s+(?:of\s+)?(?:₹|rs\.?|inr|\$)?\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*(k)?\b/i,
  ];

  for (const regex of amountPatterns) {
    const match = working.match(regex);
    if (match) {
      const numericPart = parseFloat(match[1].replace(/,/g, ''));
      const isK = Boolean(match[2] && match[2].toLowerCase() === 'k');
      if (!Number.isNaN(numericPart)) {
        amount = String(Math.round(isK ? numericPart * 1000 : numericPart));
        working = working.replace(match[0], ' ');
        break;
      }
    }
  }

  // 3. Extract Deadline
  let deadline = '';
  const now = new Date();
  now.setHours(12, 0, 0, 0);

  // 3a. ISO date YYYY-MM-DD
  const isoMatch = working.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    deadline = isoMatch[1];
    working = working.replace(isoMatch[0], ' ');
  }

  // 3b. DD/MM/YYYY or DD-MM-YYYY
  if (!deadline) {
    const dmyMatch = working.match(/\b(?:by|on|before|due)?\s*(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/i);
    if (dmyMatch) {
      const day = parseInt(dmyMatch[1], 10);
      const month = parseInt(dmyMatch[2], 10) - 1;
      let year = parseInt(dmyMatch[3], 10);
      if (year < 100) year += 2000;
      const parsed = new Date(year, month, day);
      if (!Number.isNaN(parsed.getTime())) {
        deadline = toLocalISODate(parsed);
        working = working.replace(dmyMatch[0], ' ');
      }
    }
  }

  // 3c. "day after tomorrow" / "tomorrow" / "today"
  if (!deadline) {
    const relWordMatch = working.match(/\b(?:by|on|before|due)?\s*(day after tomorrow|tomorrow|today)\b/i);
    if (relWordMatch) {
      const token = relWordMatch[1].toLowerCase();
      const offset = token === 'today' ? 0 : token === 'tomorrow' ? 1 : 2;
      deadline = getRelativeDate(offset);
      working = working.replace(relWordMatch[0], ' ');
    }
  }

  // 3d. "in N days" / "after N days" / "in N weeks"
  if (!deadline) {
    const inDaysMatch = working.match(/\b(?:in|after)\s+(\d+)\s+(day|days|week|weeks)\b/i);
    if (inDaysMatch) {
      const count = parseInt(inDaysMatch[1], 10);
      const unit = inDaysMatch[2].toLowerCase();
      const offset = unit.startsWith('week') ? count * 7 : count;
      deadline = getRelativeDate(offset);
      working = working.replace(inDaysMatch[0], ' ');
    }
  }

  // 3e. "5th Dec", "5 December", "Dec 5", "December 12th"
  if (!deadline) {
    const dayMonthMatch = working.match(
      /\b(?:by|on|before|due)?\s*(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(\d{4}))?\b/i
    );
    const monthDayMatch = !dayMonthMatch
      ? working.match(
          /\b(?:by|on|before|due)?\s*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i
        )
      : null;

    if (dayMonthMatch) {
      const day = parseInt(dayMonthMatch[1], 10);
      const month = MONTH_MAP[dayMonthMatch[2].toLowerCase()];
      let year = dayMonthMatch[3] ? parseInt(dayMonthMatch[3], 10) : now.getFullYear();
      const candidate = new Date(year, month, day);
      if (!dayMonthMatch[3] && candidate < now) {
        candidate.setFullYear(year + 1);
      }
      deadline = toLocalISODate(candidate);
      working = working.replace(dayMonthMatch[0], ' ');
    } else if (monthDayMatch) {
      const month = MONTH_MAP[monthDayMatch[1].toLowerCase()];
      const day = parseInt(monthDayMatch[2], 10);
      let year = monthDayMatch[3] ? parseInt(monthDayMatch[3], 10) : now.getFullYear();
      const candidate = new Date(year, month, day);
      if (!monthDayMatch[3] && candidate < now) {
        candidate.setFullYear(year + 1);
      }
      deadline = toLocalISODate(candidate);
      working = working.replace(monthDayMatch[0], ' ');
    }
  }

  // 3f. Weekday ("next Friday", "by Monday", "this Thursday")
  if (!deadline) {
    const weekdayMatch = working.match(
      /\b(?:by|on|before|due)?\s*(next|this)?\s*(sunday|sun|monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thurs|friday|fri|saturday|sat)\b/i
    );
    if (weekdayMatch) {
      const modifier = (weekdayMatch[1] || '').toLowerCase();
      const targetDay = WEEKDAY_MAP[weekdayMatch[2].toLowerCase()];
      const currentDay = now.getDay();
      let diff = (targetDay - currentDay + 7) % 7;
      if (diff === 0) diff = 7;
      if (modifier === 'next' && diff <= 3) diff += 7;
      deadline = getRelativeDate(diff);
      working = working.replace(weekdayMatch[0], ' ');
    }
  }

  // 4. Extract Customer Name
  let customerName = '';

  // 4a. Explicit label: "customer: Ramesh Kumar" or "client Priya Sharma"
  const explicitCustomer = working.match(
    /\b(?:customer|client|name)\s*[:\-]?\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})/
  );
  if (explicitCustomer) {
    customerName = explicitCustomer[1].trim();
    working = working.replace(explicitCustomer[0], ' ');
  }

  // 4b. Preposition pattern: "for Ramesh Kumar" or "from Priya Sharma"
  if (!customerName) {
    const prepMatch = working.match(
      /\b(?:for|from|to)\s+(?:mr\.?|mrs\.?|ms\.?|dr\.?)?\s*([A-Za-z]+(?:\s+[A-Za-z]+)?)(?=\s*(?:,|;|\.|due|by|on|tomorrow|today|next|pending|paid|unpaid|rs|₹|\d|$))/i
    );
    if (prepMatch) {
      const words = prepMatch[1]
        .trim()
        .split(/\s+/)
        .filter((w) => !NON_NAME_WORDS.has(w.toLowerCase()));
      if (words.length > 0) {
        customerName = words
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
          .join(' ');
        working = working.replace(prepMatch[0], ' ');
      }
    }
  }

  // 4c. Leading capitalized name: "Ramesh Kumar needs..." or "Priya - Website..."
  if (!customerName) {
    const leadingMatch = working.match(
      /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s*(?:needs|wants|ordered|requested|booked|-|:)/
    );
    if (leadingMatch && !NON_NAME_WORDS.has(leadingMatch[1].toLowerCase())) {
      customerName = leadingMatch[1].trim();
      working = working.replace(leadingMatch[0], ' ');
    }
  }

  // 5. Clean up remaining text as Work Details
  let workDetails = working
    .replace(/\b(already paid|paid|unpaid|pending|payment|due|settled|received|reminder|remind me)\b/gi, ' ')
    .replace(/\b(by|on|for|from|to|at|of)\s*$/gi, ' ')
    .replace(/^[\s,.\-–—:;]+|[\s,.\-–—:;]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (workDetails) {
    workDetails = workDetails.charAt(0).toUpperCase() + workDetails.slice(1);
  } else if (original) {
    workDetails = original;
  }

  return {
    customerName,
    workDetails,
    amount,
    deadline: deadline || getRelativeDate(1),
    deadlineExtracted: Boolean(deadline),
    paymentStatus,
    workStatus: 'in_progress',
    reminderEnabled: true,
    notes: '',
  };
}

// ============================================================================
// ERROR BOUNDARY
// ============================================================================

class NovaErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error?.message || 'Unexpected error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-lg border border-rose-200 p-6 text-center">
            <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto mb-3" />
            <h1 className="text-lg font-semibold text-slate-900 mb-1">
              Something went wrong in NOVA
            </h1>
            <p className="text-sm text-slate-600 mb-4">{this.state.errorMessage}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 transition"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ============================================================================
// SAMPLE PROMPTS FOR QUICK TESTING
// ============================================================================

const SAMPLE_PROMPTS = [
  'AC repair for Ramesh Kumar tomorrow Rs 1,200 pending',
  'Website redesign for Priya Sharma, 15000 rupees due next Friday',
  'Logo design for Anita Nair 4.5k by 5 Dec already paid',
  'Kitchen plumbing work for Vikram Reddy in 3 days ₹850 pending',
];

// ============================================================================
// MAIN NOVA APPLICATION
// ============================================================================

function NovaWorkspace() {
  // Persisted commitments state with safe localStorage hydration
  const [commitments, setCommitments] = useState(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
      const seeded = createInitialSampleData();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    } catch {
      return createInitialSampleData();
    }
  });

  // Voice & text capture state
  const [inputText, setInputText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [isVoiceSupported, setIsVoiceSupported] = useState(false);
  const recognitionRef = useRef(null);
  const latestTranscriptRef = useRef('');

  // Editable draft / confirmation state (used for both new extraction & editing)
  const [draft, setDraft] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [formError, setFormError] = useState('');

  // List filtering, search & delete confirmation
  const [activeTab, setActiveTab] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [dismissedBanner, setDismissedBanner] = useState(false);

  // Toast feedback
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);

  const showToast = (message, tone = 'success') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, tone });
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  };

  // Persist commitments to localStorage whenever they change
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(commitments));
    } catch {
      showToast('Unable to save to browser storage.', 'error');
    }
  }, [commitments]);

  // Detect Web Speech API availability on mount
  useEffect(() => {
    const SpeechRecognitionAPI =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);
    setIsVoiceSupported(Boolean(SpeechRecognitionAPI));

    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore cleanup errors
        }
      }
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Start or stop voice recognition
  const handleToggleVoice = () => {
    setVoiceError('');
    const SpeechRecognitionAPI =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognitionAPI) {
      setVoiceError(
        'Voice input is not supported in this browser. Please use the text box below.'
      );
      return;
    }

    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors
      }
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRecognitionAPI();
      recognition.lang = 'en-IN';
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      latestTranscriptRef.current = '';

      recognition.onstart = () => {
        setIsListening(true);
        setVoiceError('');
      };

      recognition.onresult = (event) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i += 1) {
          combined += event.results[i][0].transcript;
        }
        latestTranscriptRef.current = combined.trim();
        setInputText(combined.trim());
      };

      recognition.onerror = (event) => {
        setIsListening(false);
        if (event.error === 'not-allowed') {
          setVoiceError('Microphone permission denied. Type your commitment below instead.');
        } else if (event.error === 'no-speech') {
          setVoiceError('No speech detected. Try speaking again or use text input.');
        } else {
          setVoiceError(`Voice capture error (${event.error}). Text fallback is ready.`);
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        if (latestTranscriptRef.current) {
          const extracted = parseCommitmentText(latestTranscriptRef.current);
          setDraft(extracted);
          setEditingId(null);
          setFormError('');
          showToast('Voice captured & details extracted. Review and confirm below.');
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
      setVoiceError('Could not start microphone. Please use the text fallback below.');
    }
  };

  // Extract details from the text input
  const handleExtractFromText = () => {
    if (!inputText.trim()) {
      setVoiceError('Please speak or type a commitment first.');
      return;
    }
    setVoiceError('');
    const extracted = parseCommitmentText(inputText);
    setDraft(extracted);
    setEditingId(null);
    setFormError('');
    showToast('Details extracted. Edit if needed and confirm to save.');
  };

  // Open blank manual entry form
  const handleManualEntry = () => {
    setDraft({
      customerName: '',
      workDetails: '',
      amount: '',
      deadline: getRelativeDate(1),
      deadlineExtracted: false,
      paymentStatus: 'pending',
      workStatus: 'in_progress',
      reminderEnabled: true,
      notes: '',
    });
    setEditingId(null);
    setFormError('');
  };

  // Confirm & save commitment (new or edited)
  const handleSaveDraft = (e) => {
    e.preventDefault();
    if (!draft) return;

    const cleanName = draft.customerName.trim();
    const cleanWork = draft.workDetails.trim();
    const parsedAmount = Number(draft.amount);

    if (!cleanName) {
      setFormError('Please enter the customer name.');
      return;
    }
    if (!cleanWork) {
      setFormError('Please enter the work details.');
      return;
    }
    if (draft.amount === '' || Number.isNaN(parsedAmount) || parsedAmount < 0) {
      setFormError('Please enter a valid amount (0 or more).');
      return;
    }

    if (editingId) {
      setCommitments((prev) =>
        prev.map((item) =>
          item.id === editingId
            ? {
                ...item,
                customerName: cleanName,
                workDetails: cleanWork,
                amount: parsedAmount,
                deadline: draft.deadline,
                paymentStatus: draft.paymentStatus,
                workStatus: draft.workStatus,
                reminderEnabled: draft.reminderEnabled,
                notes: draft.notes.trim(),
              }
            : item
        )
      );
      showToast(`Updated commitment for ${cleanName}.`);
    } else {
      const newRecord = {
        id: `nova-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        customerName: cleanName,
        workDetails: cleanWork,
        amount: parsedAmount,
        deadline: draft.deadline,
        paymentStatus: draft.paymentStatus,
        workStatus: draft.workStatus,
        reminderEnabled: draft.reminderEnabled,
        notes: draft.notes.trim(),
        createdAt: new Date().toISOString(),
      };
      setCommitments((prev) => [newRecord, ...prev]);
      setInputText('');
      showToast(`Saved commitment for ${cleanName}.`);
    }

    setDraft(null);
    setEditingId(null);
    setFormError('');
  };

  // Open an existing record in the edit form
  const handleStartEdit = (record) => {
    setDraft({
      customerName: record.customerName,
      workDetails: record.workDetails,
      amount: String(record.amount),
      deadline: record.deadline || '',
      deadlineExtracted: true,
      paymentStatus: record.paymentStatus,
      workStatus: record.workStatus,
      reminderEnabled: record.reminderEnabled,
      notes: record.notes || '',
    });
    setEditingId(record.id);
    setFormError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Toggle Paid / Pending payment status
  const handleTogglePayment = (id) => {
    setCommitments((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextStatus = item.paymentStatus === 'paid' ? 'pending' : 'paid';
        showToast(
          nextStatus === 'paid'
            ? `Marked ${item.customerName}'s payment as Paid.`
            : `Marked ${item.customerName}'s payment as Pending.`
        );
        return { ...item, paymentStatus: nextStatus };
      })
    );
  };

  // Toggle Completed / In Progress work status
  const handleToggleWork = (id) => {
    setCommitments((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextStatus = item.workStatus === 'completed' ? 'in_progress' : 'completed';
        return { ...item, workStatus: nextStatus };
      })
    );
  };

  // Toggle Reminder on/off
  const handleToggleReminder = (id) => {
    setCommitments((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, reminderEnabled: !item.reminderEnabled } : item
      )
    );
  };

  // Delete commitment after inline confirmation
  const handleConfirmDelete = (id) => {
    setCommitments((prev) => prev.filter((item) => item.id !== id));
    setConfirmDeleteId(null);
    showToast('Commitment deleted.');
  };

  // Copy a polite payment/work reminder message to clipboard
  const handleCopyReminder = async (record) => {
    const message =
      record.paymentStatus === 'pending'
        ? `Hi ${record.customerName}, gentle reminder regarding "${record.workDetails}" (Amount: ${formatCurrency(
            record.amount
          )}, Due: ${formatReadableDate(record.deadline)}). Please let us know once convenient. Thank you!`
        : `Hi ${record.customerName}, quick update on "${record.workDetails}" scheduled for ${formatReadableDate(
            record.deadline
          )}. Thank you!`;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message);
        showToast(`Reminder message copied for ${record.customerName}.`);
      } else {
        showToast('Clipboard unavailable in this browser.', 'error');
      }
    } catch {
      showToast('Could not copy reminder message.', 'error');
    }
  };

  // Restore sample records for quick demo
  const handleResetDemoData = () => {
    const seeded = createInitialSampleData();
    setCommitments(seeded);
    setDismissedBanner(false);
    showToast('Sample commitments restored.');
  };

  // Derived metrics & reminder lists
  const stats = useMemo(() => {
    let pendingAmount = 0;
    let pendingCount = 0;
    let collectedAmount = 0;
    let urgentReminders = [];
    let allRemindersCount = 0;

    commitments.forEach((item) => {
      const amt = Number(item.amount) || 0;
      if (item.paymentStatus === 'pending') {
        pendingAmount += amt;
        pendingCount += 1;
      } else {
        collectedAmount += amt;
      }

      const days = getDaysUntil(item.deadline);
      const needsAction =
        item.paymentStatus === 'pending' || item.workStatus !== 'completed';
      if (item.reminderEnabled && needsAction) {
        allRemindersCount += 1;
        if (days !== null && days <= 1) {
          urgentReminders.push({ ...item, daysUntil: days });
        }
      }
    });

    urgentReminders.sort((a, b) => (a.daysUntil ?? 99) - (b.daysUntil ?? 99));

    return {
      totalCount: commitments.length,
      pendingAmount,
      pendingCount,
      collectedAmount,
      urgentReminders,
      allRemindersCount,
    };
  }, [commitments]);

  // Filtered & sorted commitments for the list view
  const filteredCommitments = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return commitments
      .filter((item) => {
        if (activeTab === 'pending') return item.paymentStatus === 'pending';
        if (activeTab === 'reminders') {
          const needsAction =
            item.paymentStatus === 'pending' || item.workStatus !== 'completed';
          return item.reminderEnabled && needsAction;
        }
        if (activeTab === 'completed') {
          return item.paymentStatus === 'paid' && item.workStatus === 'completed';
        }
        return true;
      })
      .filter((item) => {
        if (!query) return true;
        return (
          item.customerName.toLowerCase().includes(query) ||
          item.workDetails.toLowerCase().includes(query) ||
          (item.notes || '').toLowerCase().includes(query)
        );
      })
      .sort((a, b) => {
        // Put overdue / soonest deadlines first for reminders & pending tabs
        if (activeTab === 'reminders' || activeTab === 'pending') {
          const da = a.deadline || '9999-12-31';
          const db = b.deadline || '9999-12-31';
          return da.localeCompare(db);
        }
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
  }, [commitments, activeTab, searchQuery]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-16">
      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium transition-all ${
            toast.tone === 'error'
              ? 'bg-rose-600 text-white border-rose-500'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          {toast.tone === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center text-white font-bold shadow-sm">
              N
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 leading-none">
                NOVA
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Voice Commitments & Payment Tracker
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-medium">
              <ShieldCheck className="w-3.5 h-3.5" />
              Local-First • No API Key
            </span>
            <button
              type="button"
              onClick={handleManualEntry}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 text-white text-xs sm:text-sm font-medium hover:bg-slate-800 transition"
            >
              <Plus className="w-4 h-4" />
              <span>Manual Entry</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* Urgent Reminders Banner */}
        {!dismissedBanner && stats.urgentReminders.length > 0 && (
          <section
            aria-label="Urgent reminders"
            className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shrink-0 mt-0.5">
                <BellRing className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-amber-950">
                  {stats.urgentReminders.length}{' '}
                  {stats.urgentReminders.length === 1 ? 'Reminder Needs' : 'Reminders Need'}{' '}
                  Attention
                </h2>
                <p className="text-xs sm:text-sm text-amber-800 mt-0.5">
                  {stats.urgentReminders
                    .slice(0, 2)
                    .map(
                      (r) =>
                        `${r.customerName} (${formatCurrency(r.amount)} — ${
                          r.daysUntil < 0
                            ? `${Math.abs(r.daysUntil)}d overdue`
                            : r.daysUntil === 0
                            ? 'due today'
                            : 'due tomorrow'
                        })`
                    )
                    .join(' • ')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('reminders')}
                className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-medium hover:bg-amber-700 transition"
              >
                View Reminders
              </button>
              <button
                type="button"
                onClick={() => setDismissedBanner(true)}
                aria-label="Dismiss reminder banner"
                className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-100 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </section>
        )}

        {/* KPI Summary Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
              <span>Pending Payments</span>
              <IndianRupee className="w-4 h-4 text-amber-500" />
            </div>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 mt-2">
              {formatCurrency(stats.pendingAmount)}
            </p>
            <p className="text-xs text-amber-700 mt-1">
              {stats.pendingCount} unpaid {stats.pendingCount === 1 ? 'record' : 'records'}
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
              <span>Active Reminders</span>
              <Bell className="w-4 h-4 text-rose-500" />
            </div>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 mt-2">
              {stats.allRemindersCount}
            </p>
            <p className="text-xs text-rose-600 mt-1">
              {stats.urgentReminders.length} due within 24h / overdue
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
              <span>Collected Total</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            </div>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 mt-2">
              {formatCurrency(stats.collectedAmount)}
            </p>
            <p className="text-xs text-emerald-700 mt-1">Marked as paid</p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
              <span>Saved Records</span>
              <FileText className="w-4 h-4 text-indigo-500" />
            </div>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 mt-2">
              {stats.totalCount}
            </p>
            <p className="text-xs text-slate-500 mt-1">Persisted in browser</p>
          </div>
        </section>

        {/* Voice & Text Capture Panel */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600" />
                Capture Commitment (Voice or Text)
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Speak naturally or type details — NOVA extracts customer, work, amount, and
                deadline automatically.
              </p>
            </div>
            <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 self-start sm:self-auto">
              {isVoiceSupported ? 'Mic Ready + Text Fallback' : 'Text Fallback Active'}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            {/* Voice Capture Button */}
            <button
              type="button"
              onClick={handleToggleVoice}
              className={`sm:w-44 shrink-0 rounded-2xl p-4 flex flex-col items-center justify-center gap-2 font-medium text-sm transition border ${
                isListening
                  ? 'bg-rose-600 text-white border-rose-500 shadow-md animate-pulse'
                  : isVoiceSupported
                  ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700 shadow-sm'
                  : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
              }`}
            >
              {isListening ? (
                <>
                  <MicOff className="w-6 h-6" />
                  <span>Stop Listening</span>
                </>
              ) : (
                <>
                  <Mic className="w-6 h-6" />
                  <span>{isVoiceSupported ? 'Speak Now' : 'Voice Unavailable'}</span>
                </>
              )}
            </button>

            {/* Text Fallback Input */}
            <div className="flex-1 flex flex-col gap-2">
              <textarea
                rows={3}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder='Example: "Website redesign for Priya Sharma, 15000 rupees due next Friday pending"'
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 resize-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-400 mr-1">Try:</span>
                  {SAMPLE_PROMPTS.slice(0, 2).map((sample, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setInputText(sample);
                        setVoiceError('');
                      }}
                      className="text-xs px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 transition truncate max-w-[220px]"
                    >
                      {sample}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleExtractFromText}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 transition shadow-sm"
                >
                  <Sparkles className="w-4 h-4" />
                  Extract Details
                </button>
              </div>
            </div>
          </div>

          {voiceError && (
            <div className="mt-3 flex items-center gap-2 text-xs sm:text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
              <span>{voiceError}</span>
            </div>
          )}

          {/* Editable Confirmation Form */}
          {draft && (
            <form
              onSubmit={handleSaveDraft}
              className="mt-5 pt-5 border-t border-slate-200 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-indigo-950 flex items-center gap-2">
                  <Edit3 className="w-4 h-4 text-indigo-600" />
                  {editingId ? 'Edit Saved Commitment' : 'Review, Edit & Confirm Commitment'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setDraft(null);
                    setEditingId(null);
                    setFormError('');
                  }}
                  className="text-xs text-slate-500 hover:text-slate-800 inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
              </div>

              {formError && (
                <div className="text-xs sm:text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Customer Name *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={draft.customerName}
                      onChange={(e) =>
                        setDraft({ ...draft, customerName: e.target.value })
                      }
                      placeholder="e.g., Ramesh Kumar"
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Amount (₹) *
                  </label>
                  <div className="relative">
                    <IndianRupee className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={draft.amount}
                      onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
                      placeholder="e.g., 2500"
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Work Details *
                  </label>
                  <div className="relative">
                    <Briefcase className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={draft.workDetails}
                      onChange={(e) =>
                        setDraft({ ...draft, workDetails: e.target.value })
                      }
                      placeholder="e.g., Website landing page redesign"
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Deadline
                  </label>
                  <div className="relative">
                    <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="date"
                      value={draft.deadline}
                      onChange={(e) => setDraft({ ...draft, deadline: e.target.value })}
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Payment Status
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, paymentStatus: 'pending' })}
                      className={`py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                        draft.paymentStatus === 'pending'
                          ? 'bg-amber-50 border-amber-400 text-amber-800'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Pending Payment
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, paymentStatus: 'paid' })}
                      className={`py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                        draft.paymentStatus === 'paid'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Paid
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Notes (Optional)
                  </label>
                  <input
                    type="text"
                    value={draft.notes}
                    onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                    placeholder="Phone number, advance paid, delivery location..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={draft.reminderEnabled}
                    onChange={(e) =>
                      setDraft({ ...draft, reminderEnabled: e.target.checked })
                    }
                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Enable deadline & payment reminder</span>
                </label>

                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 transition shadow-sm"
                >
                  <Check className="w-4 h-4" />
                  {editingId ? 'Save Changes' : 'Confirm & Save Commitment'}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Saved Commitments, Pending Payments & Reminders Section */}
        <section className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            {/* Filter Tabs */}
            <div className="inline-flex flex-wrap gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm">
              {[
                { id: 'all', label: `All (${commitments.length})` },
                { id: 'pending', label: `Pending Payments (${stats.pendingCount})` },
                { id: 'reminders', label: `Reminders (${stats.allRemindersCount})` },
                { id: 'completed', label: 'Completed' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs sm:text-sm font-medium transition ${
                    activeTab === tab.id
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Search & Reset Demo */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 md:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search customer or work..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <button
                type="button"
                onClick={handleResetDemoData}
                title="Restore sample commitments"
                className="p-2 rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-indigo-600 hover:border-indigo-300 transition"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Records List */}
          {filteredCommitments.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center">
              <Briefcase className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <h3 className="text-sm font-semibold text-slate-800">
                No commitments match this view
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 mt-1">
                Use voice input or type a commitment above to add a new record.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {filteredCommitments.map((item) => {
                const days = getDaysUntil(item.deadline);
                const isOverdue =
                  days !== null &&
                  days < 0 &&
                  (item.paymentStatus === 'pending' || item.workStatus !== 'completed');
                const isDueToday =
                  days === 0 &&
                  (item.paymentStatus === 'pending' || item.workStatus !== 'completed');

                return (
                  <article
                    key={item.id}
                    className={`bg-white rounded-2xl border p-4 sm:p-5 shadow-sm transition ${
                      isOverdue
                        ? 'border-rose-300 bg-rose-50/20'
                        : isDueToday
                        ? 'border-amber-300'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold text-slate-900">
                            {item.customerName}
                          </h3>

                          {/* Payment Badge */}
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                              item.paymentStatus === 'paid'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {item.paymentStatus === 'paid' ? 'Paid' : 'Pending Payment'}
                          </span>

                          {/* Work Status Badge */}
                          {item.workStatus === 'completed' && (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700">
                              Work Done
                            </span>
                          )}

                          {/* Deadline Urgency Badge */}
                          {isOverdue && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-700">
                              <AlertTriangle className="w-3 h-3" />
                              Overdue by {Math.abs(days)}d
                            </span>
                          )}
                          {isDueToday && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                              <Clock className="w-3 h-3" />
                              Due Today
                            </span>
                          )}
                        </div>

                        <p className="text-sm text-slate-700">{item.workDetails}</p>

                        {item.notes && (
                          <p className="text-xs text-slate-500 italic">{item.notes}</p>
                        )}

                        <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            Due: {formatReadableDate(item.deadline)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleToggleReminder(item.id)}
                            className={`inline-flex items-center gap-1 font-medium transition ${
                              item.reminderEnabled
                                ? 'text-indigo-600 hover:text-indigo-800'
                                : 'text-slate-400 hover:text-slate-600'
                            }`}
                          >
                            <Bell className="w-3.5 h-3.5" />
                            {item.reminderEnabled ? 'Reminder On' : 'Reminder Off'}
                          </button>
                        </div>
                      </div>

                      {/* Right Amount & Action Controls */}
                      <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                        <div className="text-lg sm:text-xl font-bold text-slate-900">
                          {formatCurrency(item.amount)}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleTogglePayment(item.id)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                              item.paymentStatus === 'paid'
                                ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                                : 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                            }`}
                          >
                            {item.paymentStatus === 'paid' ? 'Mark Unpaid' : 'Mark Paid'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleWork(item.id)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50 transition"
                          >
                            {item.workStatus === 'completed' ? 'Reopen Work' : 'Mark Done'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCopyReminder(item)}
                            title="Copy reminder message"
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 transition"
                          >
                            <Copy className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleStartEdit(item)}
                            title="Edit commitment"
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 transition"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>

                          {confirmDeleteId === item.id ? (
                            <div className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                              <button
                                type="button"
                                onClick={() => handleConfirmDelete(item.id)}
                                className="text-xs font-semibold text-rose-700 hover:underline"
                              >
                                Delete
                              </button>
                              <span className="text-rose-300">|</span>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-xs text-slate-600 hover:underline"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              title="Delete commitment"
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-600 transition"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <NovaErrorBoundary>
      <NovaWorkspace />
    </NovaErrorBoundary>
  );
}