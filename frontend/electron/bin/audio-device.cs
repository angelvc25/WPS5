// audio-device.cs — Windows CoreAudio playback device enumerator & switcher
// Compatible con .NET Framework 4.0 (sin string interpolation ni dependencias externas)
//
// Modos de uso:
//   audio-device.exe --list              Devuelve JSON con dispositivos de salida activos y el predeterminado
//   audio-device.exe --set <deviceId>    Cambia el dispositivo predeterminado (Console, Multimedia, Communications)

using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

namespace AudioDeviceHelper
{
    enum EDataFlow
    {
        eRender = 0,
        eCapture = 1,
        eAll = 2
    }

    enum ERole
    {
        eConsole = 0,
        eMultimedia = 1,
        eCommunications = 2
    }

    [StructLayout(LayoutKind.Sequential)]
    struct PROPERTYKEY
    {
        public Guid fmtid;
        public uint pid;

        public PROPERTYKEY(Guid fmtid, uint pid)
        {
            this.fmtid = fmtid;
            this.pid = pid;
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    struct PROPVARIANT
    {
        public ushort vt;
        public ushort wReserved1;
        public ushort wReserved2;
        public ushort wReserved3;
        public IntPtr p;
        public IntPtr p2;
    }

    [ComImport]
    [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore
    {
        [PreserveSig] int GetCount(out uint cProps);
        [PreserveSig] int GetAt(uint iProp, out PROPERTYKEY pkey);
        [PreserveSig] int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
        [PreserveSig] int SetValue(ref PROPERTYKEY key, ref PROPVARIANT propvar);
        [PreserveSig] int Commit();
    }

    [ComImport]
    [Guid("D666063F-1587-4E43-81F1-B948E807363F")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, uint dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
        [PreserveSig] int OpenPropertyStore(uint stgmAccess, out IPropertyStore ppProperties);
        [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
        [PreserveSig] int GetState(out uint pdwState);
    }

    [ComImport]
    [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceCollection
    {
        [PreserveSig] int GetCount(out uint pcDevices);
        [PreserveSig] int Item(uint nDevice, out IMMDevice ppDevice);
    }

    [ComImport]
    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, uint dwStateMask, out IMMDeviceCollection ppDevices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
        [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string pwstrId, out IMMDevice ppDevice);
        [PreserveSig] int RegisterEndpointNotificationCallback(IntPtr pClient);
        [PreserveSig] int UnregisterEndpointNotificationCallback(IntPtr pClient);
    }

    [ComImport]
    [Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class MMDeviceEnumeratorComObject
    {
    }

    [ComImport]
    [Guid("f8679f50-850a-41cf-9c72-430f290290c8")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPolicyConfig
    {
        [PreserveSig] int GetMixFormat([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, IntPtr ppFormat);
        [PreserveSig] int GetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, int bDefault, IntPtr ppFormat);
        [PreserveSig] int ResetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName);
        [PreserveSig] int SetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, IntPtr pEndpointFormat, IntPtr MixFormat);
        [PreserveSig] int GetProcessingPeriod([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, int bDefault, IntPtr pmftDefaultPeriod, IntPtr pmftMinimumPeriod);
        [PreserveSig] int SetProcessingPeriod([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, IntPtr pmftPeriod);
        [PreserveSig] int GetShareMode([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, IntPtr pMode);
        [PreserveSig] int SetShareMode([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, IntPtr mode);
        [PreserveSig] int GetPropertyValue([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, int bFxStore, ref PROPERTYKEY key, out PROPVARIANT pv);
        [PreserveSig] int SetPropertyValue([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, int bFxStore, ref PROPERTYKEY key, ref PROPVARIANT pv);
        [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string wszDeviceId, int role);
        [PreserveSig] int SetEndpointVisibility([MarshalAs(UnmanagedType.LPWStr)] string wszDeviceId, int bVisible);
    }

    [ComImport]
    [Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")]
    class PolicyConfigClientComObject
    {
    }

    class AudioDeviceInfo
    {
        public string Id;
        public string Name;
        public string Description;
        public string Adapter;
        public int FormFactor;
        public bool IsDefault;
    }

    class Program
    {
        const uint DEVICE_STATE_ACTIVE = 0x00000001;
        const uint STGM_READ = 0x00000000;
        const ushort VT_I4 = 3;
        const ushort VT_UI4 = 19;
        const ushort VT_LPWSTR = 31;

        static readonly PROPERTYKEY PKEY_Device_FriendlyName = new PROPERTYKEY(new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), 14);
        static readonly PROPERTYKEY PKEY_Device_DeviceDesc = new PROPERTYKEY(new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), 2);
        static readonly PROPERTYKEY PKEY_DeviceInterface_FriendlyName = new PROPERTYKEY(new Guid("026E516E-B814-414B-83CD-856D6FEF4822"), 2);
        static readonly PROPERTYKEY PKEY_AudioEndpoint_FormFactor = new PROPERTYKEY(new Guid("1DA5D803-D492-4EDD-8C23-E0C0FFEE7F0E"), 0);

        [DllImport("ole32.dll")]
        static extern int PropVariantClear(ref PROPVARIANT pvar);

        static string ReadStringProp(IPropertyStore store, PROPERTYKEY key)
        {
            if (store == null) return "";
            PROPVARIANT pv = new PROPVARIANT();
            try
            {
                int hr = store.GetValue(ref key, out pv);
                if (hr == 0 && pv.vt == VT_LPWSTR && pv.p != IntPtr.Zero)
                {
                    return Marshal.PtrToStringUni(pv.p) ?? "";
                }
                return "";
            }
            catch
            {
                return "";
            }
            finally
            {
                try { PropVariantClear(ref pv); } catch { }
            }
        }

        static int ReadIntProp(IPropertyStore store, PROPERTYKEY key, int fallback)
        {
            if (store == null) return fallback;
            PROPVARIANT pv = new PROPVARIANT();
            try
            {
                int hr = store.GetValue(ref key, out pv);
                if (hr == 0 && (pv.vt == VT_UI4 || pv.vt == VT_I4))
                {
                    return pv.p.ToInt32();
                }
                return fallback;
            }
            catch
            {
                return fallback;
            }
            finally
            {
                try { PropVariantClear(ref pv); } catch { }
            }
        }

        static string EscapeJson(string s)
        {
            if (s == null) return "";
            StringBuilder sb = new StringBuilder(s.Length + 8);
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 32)
                            sb.AppendFormat("\\u{0:X4}", (int)c);
                        else
                            sb.Append(c);
                        break;
                }
            }
            return sb.ToString();
        }

        static string GetDefaultRenderId(IMMDeviceEnumerator enumerator)
        {
            try
            {
                IMMDevice defDev = null;
                int hr = enumerator.GetDefaultAudioEndpoint((int)EDataFlow.eRender, (int)ERole.eConsole, out defDev);
                if (hr == 0 && defDev != null)
                {
                    string defId = null;
                    if (defDev.GetId(out defId) == 0 && !string.IsNullOrEmpty(defId))
                    {
                        Marshal.ReleaseComObject(defDev);
                        return defId;
                    }
                    Marshal.ReleaseComObject(defDev);
                }
            }
            catch { }
            return "";
        }

        static List<AudioDeviceInfo> ListDevices()
        {
            List<AudioDeviceInfo> list = new List<AudioDeviceInfo>();
            IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
            string defaultId = GetDefaultRenderId(enumerator);

            IMMDeviceCollection collection = null;
            int hr = enumerator.EnumAudioEndpoints((int)EDataFlow.eRender, DEVICE_STATE_ACTIVE, out collection);
            if (hr != 0 || collection == null)
            {
                throw new COMException("EnumAudioEndpoints failed", hr);
            }

            uint count = 0;
            collection.GetCount(out count);
            for (uint i = 0; i < count; i++)
            {
                IMMDevice dev = null;
                IPropertyStore props = null;
                try
                {
                    if (collection.Item(i, out dev) != 0 || dev == null) continue;
                    string id = "";
                    dev.GetId(out id);
                    if (string.IsNullOrEmpty(id)) continue;

                    dev.OpenPropertyStore(STGM_READ, out props);
                    string friendlyName = ReadStringProp(props, PKEY_Device_FriendlyName);
                    string desc = ReadStringProp(props, PKEY_Device_DeviceDesc);
                    string adapter = ReadStringProp(props, PKEY_DeviceInterface_FriendlyName);
                    int formFactor = ReadIntProp(props, PKEY_AudioEndpoint_FormFactor, 10);

                    if (string.IsNullOrEmpty(friendlyName))
                    {
                        friendlyName = !string.IsNullOrEmpty(desc) ? desc : id;
                    }

                    AudioDeviceInfo info = new AudioDeviceInfo();
                    info.Id = id;
                    info.Name = friendlyName;
                    info.Description = desc;
                    info.Adapter = adapter;
                    info.FormFactor = formFactor;
                    info.IsDefault = string.Equals(id, defaultId, StringComparison.OrdinalIgnoreCase);
                    list.Add(info);
                }
                finally
                {
                    if (props != null) Marshal.ReleaseComObject(props);
                    if (dev != null) Marshal.ReleaseComObject(dev);
                }
            }

            Marshal.ReleaseComObject(collection);
            Marshal.ReleaseComObject(enumerator);
            return list;
        }

        static void PrintDevicesJson(List<AudioDeviceInfo> devices, bool success, string error)
        {
            string defaultId = "";
            for (int i = 0; i < devices.Count; i++)
            {
                if (devices[i].IsDefault)
                {
                    defaultId = devices[i].Id;
                    break;
                }
            }

            StringBuilder sb = new StringBuilder();
            sb.Append("{");
            sb.AppendFormat("\"success\":{0},", success ? "true" : "false");
            if (!string.IsNullOrEmpty(error))
            {
                sb.AppendFormat("\"error\":\"{0}\",", EscapeJson(error));
            }
            sb.AppendFormat("\"defaultDeviceId\":\"{0}\",", EscapeJson(defaultId));
            sb.Append("\"devices\":[");
            for (int i = 0; i < devices.Count; i++)
            {
                AudioDeviceInfo d = devices[i];
                if (i > 0) sb.Append(",");
                sb.Append("{");
                sb.AppendFormat("\"id\":\"{0}\",", EscapeJson(d.Id));
                sb.AppendFormat("\"name\":\"{0}\",", EscapeJson(d.Name));
                sb.AppendFormat("\"description\":\"{0}\",", EscapeJson(d.Description));
                sb.AppendFormat("\"adapter\":\"{0}\",", EscapeJson(d.Adapter));
                sb.AppendFormat("\"formFactor\":{0},", d.FormFactor);
                sb.AppendFormat("\"isDefault\":{0}", d.IsDefault ? "true" : "false");
                sb.Append("}");
            }
            sb.Append("]}");
            Console.WriteLine(sb.ToString());
        }

        static int SetDefaultDevice(string deviceId)
        {
            if (string.IsNullOrEmpty(deviceId))
            {
                Console.WriteLine("{\"success\":false,\"error\":\"missing-device-id\"}");
                return 1;
            }

            IPolicyConfig policyConfig = (IPolicyConfig)(new PolicyConfigClientComObject());
            try
            {
                int hrConsole = policyConfig.SetDefaultEndpoint(deviceId, (int)ERole.eConsole);
                int hrMultimedia = policyConfig.SetDefaultEndpoint(deviceId, (int)ERole.eMultimedia);
                int hrComm = policyConfig.SetDefaultEndpoint(deviceId, (int)ERole.eCommunications);

                if (hrConsole != 0 && hrMultimedia != 0)
                {
                    Console.WriteLine(string.Format("{{\"success\":false,\"error\":\"hr-0x{0:X8}\"}}", hrConsole));
                    return 1;
                }

                List<AudioDeviceInfo> updated = ListDevices();
                PrintDevicesJson(updated, true, null);
                return 0;
            }
            finally
            {
                if (policyConfig != null) Marshal.ReleaseComObject(policyConfig);
            }
        }

        [STAThread]
        static int Main(string[] args)
        {
            Console.OutputEncoding = Encoding.UTF8;
            try
            {
                string mode = (args != null && args.Length > 0) ? args[0].Trim() : "--list";
                if (mode.Equals("--set", StringComparison.OrdinalIgnoreCase))
                {
                    string targetId = (args.Length > 1) ? args[1].Trim() : "";
                    return SetDefaultDevice(targetId);
                }

                List<AudioDeviceInfo> devices = ListDevices();
                PrintDevicesJson(devices, true, null);
                return 0;
            }
            catch (Exception ex)
            {
                Console.WriteLine(string.Format("{{\"success\":false,\"error\":\"{0}\",\"devices\":[]}}", EscapeJson(ex.Message)));
                return 1;
            }
        }
    }
}
