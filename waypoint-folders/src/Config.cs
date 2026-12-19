using C3.ModKit;
using UnityEngine;

namespace WaypointFolders
{
    /// <summary>Mod settings (main menu, Mods, Waypoint Folders). The folders themselves are made in the game.</summary>
    public static class Config
    {
        [ModSettingGroup]
        [ModSettingDescription(
            "Key names: Keypad0 ... Keypad9, KeypadPeriod, KeypadDivide, KeypadMultiply, KeypadMinus, KeypadPlus,",
            "KeypadEnter, F1 ... F12, Insert, Home, End, PageUp, PageDown, A ... Z, Alpha0 ... Alpha9")]
        public static class Input
        {
            [ModSettingTitle("Show/hide the folder panel")]
            [ModSettingDescription("Key that shows or hides the waypoint folder panel (also outside the map).")]
            public static ModSetting<KeyCode> toggleKey = KeyCode.Keypad2;
        }

        [ModSettingGroup]
        public static class Panel
        {
            [ModSettingTitle("Open with the map")]
            [ModSettingDescription("Shows the folder panel whenever the map is open.")]
            public static ModSetting<bool> openWithMap = true;

            [ModSettingTitle("Panel on the left")]
            [ModSettingDescription("Puts the panel on the left edge of the screen instead of the right edge.")]
            public static ModSetting<bool> leftSide = false;
        }
    }
}
