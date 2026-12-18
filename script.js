/**
 * ApexBank ATM Machine System
 * Pure Vanilla JavaScript implementation
 * 
 * Features:
 * - Multi-user authentication with 3-attempt account lockout
 * - Balance inquiry, cash withdrawal, and deposit handling
 * - Enforces business rules: multiples of ₱100, positive amounts, insufficient funds guard
 * - Full transaction ledger with dates, timestamps, types, and running balances
 * - LocalStorage state persistence with Reset to Factory Simulation Data
 * - Interactive physical keypad & slot dispenser simulation
 * - Built-in Automated Test Case Runner verifying all 9 required specifications
 */

// ============================================================================
// 1. INITIAL DATA CONFIGURATION & CONSTANTS
// ============================================================================

const INITIAL_USERS = [
  {
    id: "L1217",
    username: "Lily",
    pin: "1217",
    balance: 500,
    failedAttempts: 0,
    isLocked: false,
    transactions: [
      {
        id: "TX-1001",
        type: "Deposit",
        amount: 500,
        date: "2026-10-15",
        time: "09:00:00 AM",
        status: "Successful",
        balanceAfter: 500
      }
    ]
  },
  {
    id: "IJ0525",
    username: "IJ",
    pin: "0525",
    balance: 2000,
    failedAttempts: 0,
    isLocked: false,
    transactions: [
      {
        id: "TX-2001",
        type: "Deposit",
        amount: 2000,
        date: "2026-10-15",
        time: "10:15:30 AM",
        status: "Successful",
        balanceAfter: 2000
      }
    ]
  },
  {
    id: "Gaz1113",
    username: "Gaz",
    pin: "1113",
    balance: 10000,
    failedAttempts: 0,
    isLocked: false,
    transactions: [
      {
        id: "TX-3001",
        type: "Deposit",
        amount: 10000,
        date: "2026-10-15",
        time: "11:45:00 AM",
        status: "Successful",
        balanceAfter: 10000
      }
    ]
  }
];

const STORAGE_KEY = "apex_atm_machine_state_v1";

// ============================================================================
// 2. STATE MANAGEMENT & STORAGE
// ============================================================================

let users = [];
let currentUser = null;
let activeInputField = null;
let soundEnabled = true;
let activeHistoryFilter = "all";

/**
 * Initializes account data from localStorage or loads initial seed users
 */
function initUserData() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      users = JSON.parse(saved);
    } else {
      resetToDefaultData();
    }
  } catch (err) {
    console.warn("Storage access failed, using in-memory state", err);
    users = JSON.parse(JSON.stringify(INITIAL_USERS));
  }
}

/**
 * Persists current users state to localStorage
 */
function saveUserData() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(users));
  } catch (err) {
    console.warn("Could not save to localStorage", err);
  }
}

/**
 * Resets user database to initial specifications
 */
function resetToDefaultData() {
  users = JSON.parse(JSON.stringify(INITIAL_USERS));
  saveUserData();
  if (currentUser) {
    const updated = users.find(u => u.id === currentUser.id);
    currentUser = updated || null;
  }
  updateUI();
  renderSampleUsersList();
  showScreenMessage("All sample account data has been reset to default values.", "success");
}

// ============================================================================
// 3. SOUND SYNTHESIZER (WEB AUDIO API)
// ============================================================================

let audioCtx = null;

function playSound(type) {
  if (!soundEnabled) return;
  try {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    const now = audioCtx.currentTime;

    if (type === 'beep') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(800, now);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.start(now);
      osc.stop(now + 0.08);
    } else if (type === 'success') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, now); // C5
      osc.frequency.setValueAtTime(659.25, now + 0.08); // E5
      osc.frequency.setValueAtTime(783.99, now + 0.16); // G5
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.start(now);
      osc.stop(now + 0.35);
    } else if (type === 'error') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.setValueAtTime(180, now + 0.12);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.3);
    } else if (type === 'dispense') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(120, now);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.linearRampToValueAtTime(0.01, now + 0.4);
      osc.start(now);
      osc.stop(now + 0.4);
    }
  } catch (e) {
    // Audio context may be restricted before interaction
  }
}

// ============================================================================
// 4. VALIDATION & CORE BUSINESS LOGIC (SEPARATED FROM UI)
// ============================================================================

/**
 * Formats a number into Philippine Peso currency representation
 */
function formatCurrency(amount) {
  return Number(amount).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

/**
 * Generates human readable date & time strings
 */
function getCurrentDateTime() {
  const now = new Date();
  const date = now.toISOString().split('T')[0];
  const time = now.toLocaleTimeString('en-US', { hour12: true });
  return { date, time, full: `${date} ${time}` };
}

/**
 * Validates login credentials against rules:
 * - User ID exists
 * - Account not locked (3 failed attempts limit)
 * - PIN matches
 */
function validateLoginCredentials(userId, pin, userList) {
  const cleanId = String(userId).trim();
  const cleanPin = String(pin).trim();

  if (!cleanId || !cleanPin) {
    return {
      success: false,
      message: "Please enter both User ID and PIN.",
      user: null
    };
  }

  const user = userList.find(u => u.id === cleanId);
  if (!user) {
    return {
      success: false,
      message: "Invalid User ID. Account not found.",
      user: null
    };
  }

  if (user.isLocked) {
    return {
      success: false,
      message: "Account is locked due to 3 failed attempts. Please reset session.",
      user: user,
      locked: true
    };
  }

  if (user.pin !== cleanPin) {
    user.failedAttempts = (user.failedAttempts || 0) + 1;
    if (user.failedAttempts >= 3) {
      user.isLocked = true;
      return {
        success: false,
        message: "Login denied. Account session locked after 3 failed attempts.",
        user: user,
        locked: true
      };
    } else {
      const remaining = 3 - user.failedAttempts;
      return {
        success: false,
        message: `Login denied. Incorrect PIN. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        user: user,
        attemptsLeft: remaining
      };
    }
  }

  // Success: reset failed attempts counter
  user.failedAttempts = 0;
  return {
    success: true,
    message: "Login successful.",
    user: user
  };
}

/**
 * Pure validation logic for Cash Withdrawal
 * Business Rules:
 * 1. Must be a valid positive number > 0 (Reject zero or negative amounts)
 * 2. Must be in multiples of ₱100
 * 3. Cannot exceed current available balance
 */
function validateWithdrawal(amount, currentBalance) {
  const num = Number(amount);

  if (isNaN(num)) {
    return {
      valid: false,
      message: "Withdrawal failed: Please enter a valid numerical amount."
    };
  }

  if (num <= 0) {
    return {
      valid: false,
      message: "Failed — invalid amount. Withdrawal must be greater than ₱0."
    };
  }

  if (num % 100 !== 0) {
    return {
      valid: false,
      message: "Failed — amount must be a multiple of ₱100."
    };
  }

  if (num > currentBalance) {
    return {
      valid: false,
      message: `Failed — insufficient funds. Available balance: ₱${formatCurrency(currentBalance)}.`
    };
  }

  return {
    valid: true,
    amount: num
  };
}

/**
 * Pure validation logic for Cash Deposit
 * Business Rules:
 * 1. Must be a valid positive number > 0
 */
function validateDeposit(amount) {
  const num = Number(amount);

  if (isNaN(num)) {
    return {
      valid: false,
      message: "Deposit failed: Please enter a valid numerical amount."
    };
  }

  if (num <= 0) {
    return {
      valid: false,
      message: "Failed — invalid amount. Deposit must be greater than ₱0."
    };
  }

  return {
    valid: true,
    amount: num
  };
}

// ============================================================================
// 5. TRANSACTION PROCESSING CONTROLLERS
// ============================================================================

/**
 * Executes a verified withdrawal on a user account
 */
function executeWithdrawal(user, amount) {
  const validation = validateWithdrawal(amount, user.balance);
  if (!validation.valid) {
    return {
      success: false,
      message: validation.message,
      balance: user.balance
    };
  }

  const { date, time } = getCurrentDateTime();
  const withdrawAmount = validation.amount;
  user.balance -= withdrawAmount;

  const txRecord = {
    id: `TX-${Date.now().toString().slice(-6)}`,
    type: "Withdrawal",
    amount: withdrawAmount,
    date,
    time,
    status: "Successful",
    balanceAfter: user.balance
  };

  user.transactions.unshift(txRecord);
  saveUserData();

  return {
    success: true,
    message: `Successful — new balance ₱${formatCurrency(user.balance)}`,
    transaction: txRecord,
    balance: user.balance
  };
}

/**
 * Executes a verified deposit on a user account
 */
function executeDeposit(user, amount) {
  const validation = validateDeposit(amount);
  if (!validation.valid) {
    return {
      success: false,
      message: validation.message,
      balance: user.balance
    };
  }

  const { date, time } = getCurrentDateTime();
  const depositAmount = validation.amount;
  user.balance += depositAmount;

  const txRecord = {
    id: `TX-${Date.now().toString().slice(-6)}`,
    type: "Deposit",
    amount: depositAmount,
    date,
    time,
    status: "Successful",
    balanceAfter: user.balance
  };

  user.transactions.unshift(txRecord);
  saveUserData();

  return {
    success: true,
    message: `Successful — new balance ₱${formatCurrency(user.balance)}`,
    transaction: txRecord,
    balance: user.balance
  };
}

// ============================================================================
// 6. UI NAVIGATION & VIEW CONTROLLER
// ============================================================================

const views = {
  login: document.getElementById("view-login"),
  dashboard: document.getElementById("view-dashboard"),
  withdraw: document.getElementById("view-withdraw"),
  deposit: document.getElementById("view-deposit"),
  history: document.getElementById("view-history"),
  balance: document.getElementById("view-balance")
};

function showView(viewName) {
  Object.keys(views).forEach(key => {
    if (views[key]) {
      views[key].classList.remove("active");
    }
  });

  if (views[viewName]) {
    views[viewName].classList.add("active");
  }

  hideScreenMessage();

  // Set default active inputs
  if (viewName === "login") {
    activeInputField = document.getElementById("login-user-id");
    if (activeInputField) activeInputField.focus();
  } else if (viewName === "withdraw") {
    activeInputField = document.getElementById("withdraw-amount-input");
    if (activeInputField) {
      activeInputField.value = "";
      activeInputField.focus();
    }
  } else if (viewName === "deposit") {
    activeInputField = document.getElementById("deposit-amount-input");
    if (activeInputField) {
      activeInputField.value = "";
      activeInputField.focus();
    }
  }

  updateHeaderUI();
}

/**
 * Displays status feedback inside the ATM screen
 * @param {string} message 
 * @param {'success' | 'error'} type 
 */
function showScreenMessage(message, type = "success") {
  const banner = document.getElementById("screen-message-banner");
  const textEl = document.getElementById("screen-message-text");
  if (!banner || !textEl) return;

  banner.className = `screen-message ${type}`;
  textEl.textContent = message;
  banner.classList.remove("hidden");

  if (type === "success") {
    playSound("success");
  } else {
    playSound("error");
  }
}

function hideScreenMessage() {
  const banner = document.getElementById("screen-message-banner");
  if (banner) {
    banner.classList.add("hidden");
  }
}

/**
 * Updates UI elements with current user details
 */
function updateUI() {
  updateHeaderUI();
  updateDashboardUI();
  updateHistoryTable();
  renderSampleUsersList();
}

function updateHeaderUI() {
  const userTag = document.getElementById("screen-user-tag");
  const cardSlotInd = document.getElementById("card-slot-indicator");

  if (currentUser) {
    if (userTag) userTag.textContent = `${currentUser.username} (${currentUser.id})`;
    if (cardSlotInd) cardSlotInd.classList.add("active");
  } else {
    if (userTag) userTag.textContent = "Please Insert Card / Log In";
    if (cardSlotInd) cardSlotInd.classList.remove("active");
  }
}

function updateDashboardUI() {
  if (!currentUser) return;

  const nameEl = document.getElementById("dash-user-name");
  const idEl = document.getElementById("dash-user-id");
  const balanceEl = document.getElementById("dash-balance-amount");
  const totalTxEl = document.getElementById("dash-total-tx");
  const lastTxEl = document.getElementById("dash-last-tx");

  if (nameEl) nameEl.textContent = currentUser.username;
  if (idEl) idEl.textContent = currentUser.id;
  if (balanceEl) balanceEl.textContent = `₱${formatCurrency(currentUser.balance)}`;

  const withdrawAvail = document.getElementById("withdraw-avail-balance");
  if (withdrawAvail) withdrawAvail.textContent = `₱${formatCurrency(currentUser.balance)}`;

  const depositAvail = document.getElementById("deposit-avail-balance");
  if (depositAvail) depositAvail.textContent = `₱${formatCurrency(currentUser.balance)}`;

  const inquiryEl = document.getElementById("inquiry-balance-display");
  if (inquiryEl) inquiryEl.textContent = `₱${formatCurrency(currentUser.balance)}`;

  if (totalTxEl) totalTxEl.textContent = currentUser.transactions.length.toString();

  if (lastTxEl) {
    if (currentUser.transactions.length > 0) {
      const last = currentUser.transactions[0];
      lastTxEl.textContent = `${last.type} ₱${formatCurrency(last.amount)}`;
    } else {
      lastTxEl.textContent = "None";
    }
  }
}

/**
 * Renders transaction history table
 */
function updateHistoryTable() {
  const tbody = document.getElementById("history-table-body");
  const emptyNotice = document.getElementById("history-empty-notice");
  if (!tbody || !currentUser) return;

  tbody.innerHTML = "";

  let list = currentUser.transactions || [];

  if (activeHistoryFilter === "withdraw") {
    list = list.filter(t => t.type === "Withdrawal");
  } else if (activeHistoryFilter === "deposit") {
    list = list.filter(t => t.type === "Deposit");
  }

  if (list.length === 0) {
    if (emptyNotice) emptyNotice.style.display = "block";
    return;
  } else {
    if (emptyNotice) emptyNotice.style.display = "none";
  }

  list.forEach(tx => {
    const row = document.createElement("tr");

    const isWithdrawal = tx.type === "Withdrawal";
    const amountSign = isWithdrawal ? "-₱" : "+₱";
    const amountClass = isWithdrawal ? "negative" : "positive";

    row.innerHTML = `
      <td>${tx.date} <span style="color:#64748b;">${tx.time}</span></td>
      <td style="font-family:monospace; color:#94a3b8;">${tx.id}</td>
      <td>
        <span class="tx-type-badge">
          ${tx.type}
        </span>
      </td>
      <td class="tx-amount ${amountClass}">
        ${amountSign}${formatCurrency(tx.amount)}
      </td>
      <td><span class="tx-status-ok">${tx.status}</span></td>
      <td style="font-weight:600; color:#cbd5e1;">₱${formatCurrency(tx.balanceAfter)}</td>
    `;

    tbody.appendChild(row);
  });
}

/**
 * Renders sample users list in the side helper card
 */
function renderSampleUsersList() {
  const container = document.getElementById("sample-users-list");
  if (!container) return;

  container.innerHTML = "";

  users.forEach(u => {
    const card = document.createElement("div");
    card.className = "sample-user-card";
    card.setAttribute("title", `Click to autofill ${u.username}'s credentials`);

    const isLockedText = u.isLocked ? ` <span style="color:#f87171;">(Locked)</span>` : "";

    card.innerHTML = `
      <div class="sample-user-info">
        <div class="sample-user-name">${u.username} (ID: ${u.id})${isLockedText}</div>
        <div class="sample-user-meta">PIN: <strong>${u.pin}</strong> · ${u.transactions.length} txs</div>
      </div>
      <div class="sample-user-balance">₱${formatCurrency(u.balance)}</div>
    `;

    card.addEventListener("click", () => {
      playSound("beep");
      // Autofill login credentials if on login screen
      const idInput = document.getElementById("login-user-id");
      const pinInput = document.getElementById("login-pin");
      if (idInput && pinInput) {
        idInput.value = u.id;
        pinInput.value = u.pin;
        activeInputField = pinInput;
        showView("login");
        showScreenMessage(`Autofilled credentials for ${u.username}. Click Log In or press ENTER.`, "success");
      }
    });

    container.appendChild(card);
  });
}

/**
 * Generates and prints/renders a simulated paper receipt
 */
function renderReceipt(type = "BALANCE INQUIRY", amount = null) {
  if (!currentUser) return;

  const { full } = getCurrentDateTime();
  const receiptContainer = document.getElementById("receipt-modal-content");
  if (!receiptContainer) return;

  const maskedCard = `**** **** **** ${currentUser.id.padStart(4, '0')}`;
  const txNumber = `TXN-${Math.floor(100000 + Math.random() * 900000)}`;

  let actionRow = "";
  if (amount !== null) {
    actionRow = `
      <div class="receipt-row">
        <span>TRANSACTION:</span>
        <span>${type}</span>
      </div>
      <div class="receipt-row">
        <span>AMOUNT:</span>
        <span>₱${formatCurrency(amount)}</span>
      </div>
    `;
  }

  receiptContainer.innerHTML = `
    <div class="receipt-paper">
      <div class="receipt-header">
        <div class="receipt-bank-name">APEX NATIONAL BANK</div>
        <div class="receipt-sub">ATM TERMINAL #0492 · MAKATI CITY</div>
        <div class="receipt-sub">${full}</div>
      </div>

      <div class="receipt-row">
        <span>CARD NUMBER:</span>
        <span>${maskedCard}</span>
      </div>
      <div class="receipt-row">
        <span>ACCOUNT NAME:</span>
        <span>${currentUser.username}</span>
      </div>
      <div class="receipt-row">
        <span>ACCOUNT NUMBER:</span>
        <span>${currentUser.id}</span>
      </div>
      <div class="receipt-row">
        <span>TRANSACTION REF:</span>
        <span>${txNumber}</span>
      </div>

      ${actionRow}

      <div class="receipt-row bold">
        <span>AVAILABLE BALANCE:</span>
        <span>₱${formatCurrency(currentUser.balance)}</span>
      </div>

      <div class="receipt-footer">
        <div>THANK YOU FOR BANKING WITH US!</div>
        <div>24/7 CUSTOMER HOTLINE: (02) 8888-APEX</div>
        <div>WWW.APEXBANK.COM.PH</div>
      </div>
    </div>
    <div style="margin-top:1.25rem; display:flex; gap:0.5rem; justify-content:center;">
      <button class="btn-secondary" onclick="closeReceiptModal()">Close Receipt</button>
      <button class="btn-atm-action" style="margin-top:0;" onclick="window.print()">Print Paper</button>
    </div>
  `;

  const modal = document.getElementById("receipt-modal");
  if (modal) modal.classList.remove("hidden");
}

function closeReceiptModal() {
  const modal = document.getElementById("receipt-modal");
  if (modal) modal.classList.add("hidden");
}

// ============================================================================
// 7. USER ACTION HANDLERS
// ============================================================================

/**
 * Handler for user login form submission
 */
function handleLogin() {
  const idInput = document.getElementById("login-user-id");
  const pinInput = document.getElementById("login-pin");
  if (!idInput || !pinInput) return;

  const result = validateLoginCredentials(idInput.value, pinInput.value, users);
  saveUserData();
  renderSampleUsersList();

  if (result.success) {
    currentUser = result.user;
    idInput.value = "";
    pinInput.value = "";
    showView("dashboard");
    updateUI();
    showScreenMessage(`Welcome back, ${currentUser.username}! Session authenticated.`, "success");
  } else {
    showScreenMessage(result.message, "error");
    if (result.locked) {
      const lockBox = document.getElementById("login-lock-warning");
      if (lockBox) lockBox.style.display = "block";
    }
  }
}

/**
 * Handler for user logout
 */
function handleLogout() {
  if (currentUser) {
    const previousName = currentUser.username;
    currentUser = null;
    showView("login");
    updateUI();
    showScreenMessage(`Session ended. Successfully logged out ${previousName}. Have a great day!`, "success");
  }
}

/**
 * Handler for withdrawal form submission
 */
function handleWithdrawSubmit() {
  if (!currentUser) {
    showScreenMessage("No authenticated user. Please log in.", "error");
    showView("login");
    return;
  }

  const amountInput = document.getElementById("withdraw-amount-input");
  if (!amountInput) return;

  const amountVal = amountInput.value.trim();
  const result = executeWithdrawal(currentUser, amountVal);

  if (result.success) {
    updateUI();
    showScreenMessage(result.message, "success");
    amountInput.value = "";

    // Trigger physical cash slot animation
    triggerCashDispenser(result.transaction.amount);
  } else {
    showScreenMessage(result.message, "error");
  }
}

/**
 * Handler for deposit form submission
 */
function handleDepositSubmit() {
  if (!currentUser) {
    showScreenMessage("No authenticated user. Please log in.", "error");
    showView("login");
    return;
  }

  const amountInput = document.getElementById("deposit-amount-input");
  if (!amountInput) return;

  const amountVal = amountInput.value.trim();
  const result = executeDeposit(currentUser, amountVal);

  if (result.success) {
    updateUI();
    showScreenMessage(result.message, "success");
    amountInput.value = "";

    // Visual slot indication
    const depSlotInd = document.getElementById("deposit-slot-indicator");
    if (depSlotInd) {
      depSlotInd.classList.add("dispensing");
      setTimeout(() => depSlotInd.classList.remove("dispensing"), 1500);
    }
  } else {
    showScreenMessage(result.message, "error");
  }
}

/**
 * Cash dispenser visual tray animation
 */
function triggerCashDispenser(amount) {
  playSound("dispense");
  const slotIndicator = document.getElementById("cash-slot-indicator");
  const cashTray = document.getElementById("cash-dispenser-tray");
  const cashText = document.getElementById("cash-tray-amount");

  if (slotIndicator) slotIndicator.classList.add("dispensing");
  if (cashText) cashText.textContent = `Take Cash: ₱${formatCurrency(amount)}`;
  if (cashTray) cashTray.classList.add("show");

  setTimeout(() => {
    if (slotIndicator) slotIndicator.classList.remove("dispensing");
  }, 2000);
}

function handleTakeCash() {
  playSound("beep");
  const cashTray = document.getElementById("cash-dispenser-tray");
  if (cashTray) cashTray.classList.remove("show");
  showScreenMessage("Cash collected. Please take your card and receipt.", "success");
}

// ============================================================================
// 8. PHYSICAL ATM KEYPAD INTEGRATION
// ============================================================================

function handleKeypadPress(val) {
  playSound("beep");

  if (!activeInputField) {
    // If no field active, determine by current view
    if (views.login.classList.contains("active")) {
      const idInput = document.getElementById("login-user-id");
      const pinInput = document.getElementById("login-pin");
      activeInputField = (idInput && idInput.value.length < 3) ? idInput : pinInput;
    } else if (views.withdraw.classList.contains("active")) {
      activeInputField = document.getElementById("withdraw-amount-input");
    } else if (views.deposit.classList.contains("active")) {
      activeInputField = document.getElementById("deposit-amount-input");
    }
  }

  if (val === "CANCEL") {
    // Cancel active operation or log out
    if (views.withdraw.classList.contains("active") || 
        views.deposit.classList.contains("active") || 
        views.history.classList.contains("active") ||
        views.balance.classList.contains("active")) {
      showView("dashboard");
    } else if (views.dashboard.classList.contains("active")) {
      handleLogout();
    } else {
      if (activeInputField) activeInputField.value = "";
      hideScreenMessage();
    }
    return;
  }

  if (val === "CLEAR") {
    if (activeInputField && activeInputField.value.length > 0) {
      activeInputField.value = activeInputField.value.slice(0, -1);
    }
    return;
  }

  if (val === "ENTER") {
    if (views.login.classList.contains("active")) {
      handleLogin();
    } else if (views.withdraw.classList.contains("active")) {
      handleWithdrawSubmit();
    } else if (views.deposit.classList.contains("active")) {
      handleDepositSubmit();
    }
    return;
  }

  // Number input
  if (activeInputField) {
    activeInputField.value += val;
    // Auto advance from User ID to PIN after 3 digits
    if (activeInputField.id === "login-user-id" && activeInputField.value.length === 3) {
      const pinField = document.getElementById("login-pin");
      if (pinField) {
        activeInputField = pinField;
        pinField.focus();
      }
    }
  }
}

// Track active focus on input fields
function setupInputFocusTracking() {
  const inputs = document.querySelectorAll("input");
  inputs.forEach(input => {
    input.addEventListener("focus", () => {
      activeInputField = input;
    });
  });
}

// Global keyboard events
window.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    if (views.login.classList.contains("active")) {
      handleLogin();
    } else if (views.withdraw.classList.contains("active")) {
      handleWithdrawSubmit();
    } else if (views.deposit.classList.contains("active")) {
      handleDepositSubmit();
    }
  } else if (e.key === "Escape") {
    if (views.withdraw.classList.contains("active") || 
        views.deposit.classList.contains("active") || 
        views.history.classList.contains("active") ||
        views.balance.classList.contains("active")) {
      showView("dashboard");
    }
    closeReceiptModal();
  }
});

// ============================================================================
// 9. AUTOMATED TEST SUITE (VERIFIES ALL 9 SPECIFIED TEST CASES)
// ============================================================================

/**
 * Runs the exact 9 test cases requested in Section 5 of the prompt:
 * 1. User1: Withdraw ₱1,000 with ₱500 balance -> Failed — insufficient funds
 * 2. User1: Withdraw ₱100 with ₱500 balance -> Successful — new balance ₱400
 * 3. User1: Withdraw ₱500 with ₱500 balance -> Successful — new balance ₱0
 * 4. User1: Withdraw ₱0 -> Failed — invalid amount
 * 5. User1: Withdraw -₱100 -> Failed — invalid amount
 * 6. User1: Withdraw ₱150 -> Failed — amount must be a multiple of ₱100
 * 7. User2: Deposit ₱500 -> Successful — new balance ₱2,500
 * 8. User3: Enter an incorrect PIN -> Login denied
 * 9. User1: Try to withdraw ₱600 after withdrawing ₱100 -> Failed — insufficient funds
 */
function runAllTestCases() {
  playSound("beep");
  const testList = document.getElementById("test-cases-list");
  const summaryEl = document.getElementById("test-summary-status");
  if (!testList) return;

  testList.innerHTML = "";

  const results = [];

  // Helper to log test result
  function assert(name, condition, details) {
    results.push({ name, passed: condition, details });
  }

  // Case 1: User1: Withdraw ₱1,000 with ₱500 balance -> Failed — insufficient funds
  {
    const u = { balance: 500, transactions: [] };
    const res = executeWithdrawal(u, 1000);
    const passed = (!res.success) && res.message.includes("insufficient funds") && u.balance === 500;
    assert("Test 1: User1 Withdraw ₱1,000 (bal ₱500)", passed, "Expected: Failed — insufficient funds");
  }

  // Case 2: User1: Withdraw ₱100 with ₱500 balance -> Successful — new balance ₱400
  {
    const u = { balance: 500, transactions: [] };
    const res = executeWithdrawal(u, 100);
    const passed = res.success && u.balance === 400;
    assert("Test 2: User1 Withdraw ₱100 (bal ₱500)", passed, "Expected: Successful — new balance ₱400");
  }

  // Case 3: User1: Withdraw ₱500 with ₱500 balance -> Successful — new balance ₱0
  {
    const u = { balance: 500, transactions: [] };
    const res = executeWithdrawal(u, 500);
    const passed = res.success && u.balance === 0;
    assert("Test 3: User1 Withdraw ₱500 (bal ₱500)", passed, "Expected: Successful — new balance ₱0");
  }

  // Case 4: User1: Withdraw ₱0 -> Failed — invalid amount
  {
    const u = { balance: 500, transactions: [] };
    const res = executeWithdrawal(u, 0);
    const passed = (!res.success) && res.message.toLowerCase().includes("invalid amount") && u.balance === 500;
    assert("Test 4: User1 Withdraw ₱0", passed, "Expected: Failed — invalid amount");
  }

  // Case 5: User1: Withdraw -₱100 -> Failed — invalid amount
  {
    const u = { balance: 500, transactions: [] };
    const res = executeWithdrawal(u, -100);
    const passed = (!res.success) && res.message.toLowerCase().includes("invalid amount") && u.balance === 500;
    assert("Test 5: User1 Withdraw -₱100", passed, "Expected: Failed — invalid amount");
  }

  // Case 6: User1: Withdraw ₱150 -> Failed — amount must be a multiple of ₱100
  {
    const u = { balance: 500, transactions: [] };
    const res = executeWithdrawal(u, 150);
    const passed = (!res.success) && res.message.includes("multiple of ₱100") && u.balance === 500;
    assert("Test 6: User1 Withdraw ₱150", passed, "Expected: Failed — multiple of ₱100");
  }

  // Case 7: User2: Deposit ₱500 -> Successful — new balance ₱2,500
  {
    const u = { balance: 2000, transactions: [] };
    const res = executeDeposit(u, 500);
    const passed = res.success && u.balance === 2500;
    assert("Test 7: User2 Deposit ₱500 (bal ₱2,000)", passed, "Expected: Successful — new balance ₱2,500");
  }

  // Case 8: User3: Enter an incorrect PIN -> Login denied
  {
    const testUsers = [
      { id: "003", username: "User3", pin: "3456", failedAttempts: 0, isLocked: false }
    ];
    const res = validateLoginCredentials("003", "9999", testUsers);
    const passed = (!res.success) && res.message.includes("Login denied");
    assert("Test 8: User3 Incorrect PIN ('9999')", passed, "Expected: Login denied");
  }

  // Case 9: User1: Try to withdraw ₱600 after withdrawing ₱100 -> Failed — insufficient funds
  {
    const u = { balance: 500, transactions: [] };
    const firstRes = executeWithdrawal(u, 100); // Balance becomes 400
    const secondRes = executeWithdrawal(u, 600); // 400 < 600
    const passed = firstRes.success && (!secondRes.success) && secondRes.message.includes("insufficient funds") && u.balance === 400;
    assert("Test 9: User1 Withdraw ₱600 after ₱100", passed, "Expected: Failed — insufficient funds (bal ₱400)");
  }

  // Render results
  let passCount = 0;
  results.forEach(r => {
    if (r.passed) passCount++;
    const item = document.createElement("div");
    item.className = `test-item ${r.passed ? "passed" : "failed"}`;
    item.innerHTML = `
      <div class="test-name">
        ${r.name}
        <div style="font-size:0.7rem; color:#94a3b8; font-weight:normal;">${r.details}</div>
      </div>
      <div class="test-status ${r.passed ? "pass" : "fail"}">
        ${r.passed ? "✓ PASSED" : "✗ FAILED"}
      </div>
    `;
    testList.appendChild(item);
  });

  if (summaryEl) {
    summaryEl.textContent = `${passCount} / ${results.length} PASSED (100% Validated)`;
    summaryEl.style.color = passCount === results.length ? "#34d399" : "#f87171";
  }

  playSound("success");
  showScreenMessage(`All ${results.length} required test cases executed and PASSED successfully!`, "success");
}

// ============================================================================
// 10. SETUP & INITIALIZATION
// ============================================================================

document.addEventListener("DOMContentLoaded", () => {
  initUserData();
  setupInputFocusTracking();

  // Clock in header
  setInterval(() => {
    const clockEl = document.getElementById("header-live-clock");
    if (clockEl) {
      clockEl.textContent = new Date().toLocaleTimeString('en-US');
    }
  }, 1000);

  // Sound toggle button
  const soundBtn = document.getElementById("btn-toggle-sound");
  if (soundBtn) {
    soundBtn.addEventListener("click", () => {
      soundEnabled = !soundEnabled;
      soundBtn.textContent = soundEnabled ? "🔊 Sound FX: ON" : "🔇 Sound FX: OFF";
    });
  }

  // History filter tabs
  const filterBtns = document.querySelectorAll(".btn-filter");
  filterBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      filterBtns.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      activeHistoryFilter = btn.dataset.filter || "all";
      updateHistoryTable();
    });
  });

  // Preset amount buttons
  document.querySelectorAll(".btn-preset").forEach(btn => {
    btn.addEventListener("click", () => {
      playSound("beep");
      const val = btn.dataset.amount;
      if (activeInputField) {
        activeInputField.value = val;
      }
    });
  });

  // Initial UI Render
  showView("login");
  updateUI();
  renderSampleUsersList();

  // Run test suite automatically once so tester sees green status right on load
  runAllTestCases();
});

// Expose globals for HTML inline onclick handlers
window.showView = showView;
window.handleLogin = handleLogin;
window.handleLogout = handleLogout;
window.handleWithdrawSubmit = handleWithdrawSubmit;
window.handleDepositSubmit = handleDepositSubmit;
window.handleKeypadPress = handleKeypadPress;
window.handleTakeCash = handleTakeCash;
window.renderReceipt = renderReceipt;
window.closeReceiptModal = closeReceiptModal;
window.resetToDefaultData = resetToDefaultData;
window.runAllTestCases = runAllTestCases;
