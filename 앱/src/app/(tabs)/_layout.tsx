import { Tabs } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors as c } from "../../presentation/theme";
export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.coral,
        tabBarInactiveTintColor: c.muted,
        tabBarStyle: { backgroundColor: c.card, borderTopColor: c.border },
        tabBarLabelStyle: { fontWeight: "600", fontSize: 11 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "캘린더",
          tabBarIcon: ({ focused, size }) => (
            <Ionicons
              name="calendar-outline"
              size={size}
              color={focused ? c.coral : c.muted}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="customers"
        options={{
          title: "고객·미수",
          tabBarIcon: ({ focused, size }) => (
            <Ionicons
              name="people-outline"
              size={size}
              color={focused ? c.coral : c.muted}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="menus"
        options={{
          title: "시술메뉴",
          tabBarIcon: ({ focused, size }) => (
            <Ionicons
              name="flower-outline"
              size={size}
              color={focused ? c.coral : c.muted}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="reports"
        options={{
          title: "월매출",
          tabBarIcon: ({ focused, size }) => (
            <Ionicons
              name="bar-chart-outline"
              size={size}
              color={focused ? c.coral : c.muted}
            />
          ),
        }}
      />
    </Tabs>
  );
}
