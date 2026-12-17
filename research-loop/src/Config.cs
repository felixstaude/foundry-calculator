using C3.ModKit;
using UnityEngine;

namespace ResearchLoop
{
    /// <summary>Mod settings (main menu, Mods, Research Loop). The loop itself is set up in the game window.</summary>
    public static class Config
    {
        [ModSettingGroup]
        [ModSettingDescription(
            "Key names: Keypad0 ... Keypad9, KeypadPeriod, KeypadDivide, KeypadMultiply, KeypadMinus, KeypadPlus,",
            "KeypadEnter, F1 ... F12, Insert, Home, End, PageUp, PageDown, A ... Z, Alpha0 ... Alpha9")]
        public static class Input
        {
            [ModSettingTitle("Open window")]
            [ModSettingDescription("Key that opens the Research Loop window in a running game.")]
            public static ModSetting<KeyCode> openKey = KeyCode.Keypad1;
        }
    }
}
