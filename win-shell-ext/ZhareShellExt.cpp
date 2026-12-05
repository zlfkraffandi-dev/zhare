#define UNICODE
#define _UNICODE
#define WIN32_LEAN_AND_MEAN

#include <windows.h>
#include <shobjidl_core.h>
#include <shlwapi.h>
#include <shellapi.h>
#include <winhttp.h>
#include <new>
#include <string>
#include <vector>
#include <atomic>

// {7E6C8F4A-4B21-4D89-9C12-5A8B3F1E0249}
static const CLSID CLSID_ZhareExplorerCommand =
    {0x7e6c8f4a, 0x4b21, 0x4d89, {0x9c, 0x12, 0x5a, 0x8b, 0x3f, 0x1e, 0x02, 0x49}};

static HINSTANCE g_hInst = nullptr;
static std::atomic<long> g_dllRefCount{0};

static std::wstring GetZhareExePath() {
    wchar_t buf[MAX_PATH] = {};
    DWORD len = GetModuleFileNameW(g_hInst, buf, MAX_PATH);
    if (len == 0 || len >= MAX_PATH) {
        return L"zhare.exe";
    }
    std::wstring path(buf, len);
    size_t slash = path.find_last_of(L"\\/");
    if (slash != std::wstring::npos) {
        path = path.substr(0, slash + 1);
    }
    path += L"zhare.exe";
    return path;
}

static std::string WideToUtf8(const std::wstring& w) {
    if (w.empty()) return {};
    int needed = WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), nullptr, 0, nullptr, nullptr);
    if (needed <= 0) return {};
    std::string out(needed, '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), &out[0], needed, nullptr, nullptr);
    return out;
}

static std::string JsonEscape(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 16);
    for (unsigned char c : s) {
        switch (c) {
            case '"':  out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\b': out += "\\b"; break;
            case '\f': out += "\\f"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (c < 0x20) {
                    char tmp[8];
                    wsprintfA(tmp, "\\u%04x", c);
                    out += tmp;
                } else {
                    out.push_back((char)c);
                }
        }
    }
    return out;
}

// Fast loopback IPC to running Zhare instance (works across MSIX Packaged COM boundaries with zero process spawn!)
static bool TryPostToRunningZhare(const std::vector<std::wstring>& paths) {
    std::string body = "{\"paths\":[";
    for (size_t i = 0; i < paths.size(); ++i) {
        if (i > 0) body += ",";
        body += "\"";
        body += JsonEscape(WideToUtf8(paths[i]));
        body += "\"";
    }
    body += "]}";

    HINTERNET hSession = WinHttpOpen(L"ZhareShellExt/1.0", WINHTTP_ACCESS_TYPE_NO_PROXY, WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
    if (!hSession) return false;

    WinHttpSetTimeouts(hSession, 400, 400, 1000, 1500);
    HINTERNET hConnect = WinHttpConnect(hSession, L"127.0.0.1", 53316, 0);
    if (!hConnect) {
        WinHttpCloseHandle(hSession);
        return false;
    }

    HINTERNET hRequest = WinHttpOpenRequest(hConnect, L"POST", L"/stage", nullptr, WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, 0);
    if (!hRequest) {
        WinHttpCloseHandle(hConnect);
        WinHttpCloseHandle(hSession);
        return false;
    }

    const wchar_t* headers = L"Content-Type: application/json\r\n";
    BOOL sent = WinHttpSendRequest(
        hRequest,
        headers,
        (DWORD)-1L,
        (LPVOID)body.data(),
        (DWORD)body.size(),
        (DWORD)body.size(),
        0
    );

    bool ok = false;
    if (sent && WinHttpReceiveResponse(hRequest, nullptr)) {
        DWORD status = 0;
        DWORD sz = sizeof(status);
        if (WinHttpQueryHeaders(hRequest, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_HEADER_NAME_BY_INDEX, &status, &sz, WINHTTP_NO_HEADER_INDEX)) {
            ok = (status >= 200 && status < 300);
        }
    }

    WinHttpCloseHandle(hRequest);
    WinHttpCloseHandle(hConnect);
    WinHttpCloseHandle(hSession);
    return ok;
}

class ZhareExplorerCommand final : public IExplorerCommand {
    std::atomic<long> m_refCount{1};

public:
    ZhareExplorerCommand() {
        g_dllRefCount.fetch_add(1, std::memory_order_relaxed);
    }

    ~ZhareExplorerCommand() {
        g_dllRefCount.fetch_sub(1, std::memory_order_relaxed);
    }

    IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (IsEqualIID(riid, IID_IUnknown) || IsEqualIID(riid, IID_IExplorerCommand)) {
            *ppv = static_cast<IExplorerCommand*>(this);
            AddRef();
            return S_OK;
        }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }

    IFACEMETHODIMP_(ULONG) AddRef() override {
        return static_cast<ULONG>(m_refCount.fetch_add(1, std::memory_order_relaxed) + 1);
    }

    IFACEMETHODIMP_(ULONG) Release() override {
        long count = m_refCount.fetch_sub(1, std::memory_order_acq_rel) - 1;
        if (count == 0) {
            delete this;
        }
        return static_cast<ULONG>(count);
    }

    IFACEMETHODIMP GetTitle(IShellItemArray*, LPWSTR* ppszName) override {
        return SHStrDupW(L"Send with Zhare", ppszName);
    }

    IFACEMETHODIMP GetIcon(IShellItemArray*, LPWSTR* ppszIcon) override {
        std::wstring icon = GetZhareExePath() + L",0";
        return SHStrDupW(icon.c_str(), ppszIcon);
    }

    IFACEMETHODIMP GetToolTip(IShellItemArray*, LPWSTR* ppszInfotip) override {
        return SHStrDupW(L"Send selected files or folders with Zhare", ppszInfotip);
    }

    IFACEMETHODIMP GetCanonicalName(GUID* pguidCommandName) override {
        if (!pguidCommandName) return E_POINTER;
        *pguidCommandName = CLSID_ZhareExplorerCommand;
        return S_OK;
    }

    IFACEMETHODIMP GetState(IShellItemArray* psiItemArray, BOOL, EXPCMDSTATE* pCmdState) override {
        if (!pCmdState) return E_POINTER;
        if (!psiItemArray) {
            *pCmdState = ECS_HIDDEN;
            return S_OK;
        }
        DWORD count = 0;
        if (SUCCEEDED(psiItemArray->GetCount(&count)) && count > 0) {
            *pCmdState = ECS_ENABLED;
        } else {
            *pCmdState = ECS_HIDDEN;
        }
        return S_OK;
    }

    IFACEMETHODIMP Invoke(IShellItemArray* psiItemArray, IBindCtx*) override {
        if (!psiItemArray) return S_OK;

        DWORD count = 0;
        if (FAILED(psiItemArray->GetCount(&count)) || count == 0) {
            return S_OK;
        }

        std::vector<std::wstring> paths;
        paths.reserve(count);

        for (DWORD i = 0; i < count; ++i) {
            IShellItem* item = nullptr;
            if (SUCCEEDED(psiItemArray->GetItemAt(i, &item)) && item) {
                PWSTR pszPath = nullptr;
                if (SUCCEEDED(item->GetDisplayName(SIGDN_FILESYSPATH, &pszPath)) && pszPath) {
                    paths.emplace_back(pszPath);
                    CoTaskMemFree(pszPath);
                }
                item->Release();
            }
        }

        if (paths.empty()) {
            return S_OK;
        }

        // Grant foreground activation rights to Zhare before waking it
        AllowSetForegroundWindow(ASFW_ANY);

        // 1. Instant loopback IPC if Zhare is already running in tray
        if (TryPostToRunningZhare(paths)) {
            return S_OK;
        }

        // 2. Fallback: launch zhare.exe cleanly via ShellExecuteExW if not running yet
        std::wstring exePath = GetZhareExePath();
        std::wstring params;
        for (size_t i = 0; i < paths.size(); ++i) {
            if (i > 0) params += L" ";
            params += L"\"";
            params += paths[i];
            params += L"\"";
        }

        SHELLEXECUTEINFOW sei{};
        sei.cbSize = sizeof(sei);
        sei.fMask = SEE_MASK_NOASYNC;
        sei.lpVerb = L"open";
        sei.lpFile = exePath.c_str();
        sei.lpParameters = params.c_str();
        sei.nShow = SW_SHOWNORMAL;
        ShellExecuteExW(&sei);

        return S_OK;
    }

    IFACEMETHODIMP GetFlags(EXPCMDFLAGS* pFlags) override {
        if (!pFlags) return E_POINTER;
        *pFlags = ECF_DEFAULT;
        return S_OK;
    }

    IFACEMETHODIMP EnumSubCommands(IEnumExplorerCommand** ppEnum) override {
        if (ppEnum) *ppEnum = nullptr;
        return E_NOTIMPL;
    }
};

class ZhareClassFactory final : public IClassFactory {
    std::atomic<long> m_refCount{1};

public:
    ZhareClassFactory() {
        g_dllRefCount.fetch_add(1, std::memory_order_relaxed);
    }

    ~ZhareClassFactory() {
        g_dllRefCount.fetch_sub(1, std::memory_order_relaxed);
    }

    IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (IsEqualIID(riid, IID_IUnknown) || IsEqualIID(riid, IID_IClassFactory)) {
            *ppv = static_cast<IClassFactory*>(this);
            AddRef();
            return S_OK;
        }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }

    IFACEMETHODIMP_(ULONG) AddRef() override {
        return static_cast<ULONG>(m_refCount.fetch_add(1, std::memory_order_relaxed) + 1);
    }

    IFACEMETHODIMP_(ULONG) Release() override {
        long count = m_refCount.fetch_sub(1, std::memory_order_acq_rel) - 1;
        if (count == 0) {
            delete this;
        }
        return static_cast<ULONG>(count);
    }

    IFACEMETHODIMP CreateInstance(IUnknown* pUnkOuter, REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        if (pUnkOuter != nullptr) return CLASS_E_NOAGGREGATION;

        ZhareExplorerCommand* cmd = new (std::nothrow) ZhareExplorerCommand();
        if (!cmd) return E_OUTOFMEMORY;

        HRESULT hr = cmd->QueryInterface(riid, ppv);
        cmd->Release();
        return hr;
    }

    IFACEMETHODIMP LockServer(BOOL fLock) override {
        if (fLock) {
            g_dllRefCount.fetch_add(1, std::memory_order_relaxed);
        } else {
            g_dllRefCount.fetch_sub(1, std::memory_order_relaxed);
        }
        return S_OK;
    }
};

BOOL APIENTRY DllMain(HMODULE hModule, DWORD ul_reason_for_call, LPVOID) {
    if (ul_reason_for_call == DLL_PROCESS_ATTACH) {
        g_hInst = hModule;
        DisableThreadLibraryCalls(hModule);
    }
    return TRUE;
}

STDAPI DllCanUnloadNow() {
    return g_dllRefCount.load(std::memory_order_acquire) == 0 ? S_OK : S_FALSE;
}

STDAPI DllGetClassObject(REFCLSID rclsid, REFIID riid, LPVOID* ppv) {
    if (!ppv) return E_POINTER;
    *ppv = nullptr;
    if (!IsEqualCLSID(rclsid, CLSID_ZhareExplorerCommand)) {
        return CLASS_E_CLASSNOTAVAILABLE;
    }
    ZhareClassFactory* factory = new (std::nothrow) ZhareClassFactory();
    if (!factory) return E_OUTOFMEMORY;
    HRESULT hr = factory->QueryInterface(riid, ppv);
    factory->Release();
    return hr;
}
