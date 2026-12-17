using C3.ModKit;
using UnityEngine;

namespace ResearchSync
{
    /// <summary>Mod settings (main menu, Mods, Research Sync). The mod code itself is entered in the game window.</summary>
    public static class Config
    {
        [ModSettingGroup]
        [ModSettingDescription(
            "Key names: Keypad0 ... Keypad9, KeypadPeriod, KeypadDivide, KeypadMultiply, KeypadMinus, KeypadPlus,",
            "KeypadEnter, F1 ... F12, Insert, Home, End, PageUp, PageDown, A ... Z, Alpha0 ... Alpha9")]
        public static class Input
        {
            [ModSettingTitle("Open window")]
            [ModSettingDescription("Key that opens the Research Sync window in a running game.")]
            public static ModSetting<KeyCode> openKey = KeyCode.Keypad0;
        }

        [ModSettingGroup]
        public static class Sync
        {
            [ModSettingTitle("Send research automatically")]
            [ModSettingDescription("Sends the research state when it changes (checked every 20 seconds).")]
            public static ModSetting<bool> enabled = true;
        }
    }
}
